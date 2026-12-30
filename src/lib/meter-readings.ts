import { prisma } from "@/lib/prisma";
import { parseDecimal, READING_REASONS } from "@/lib/schemas";

export type ReadingInput = { meter: string; date: string; value: string | number; reason?: string | null; note?: string | null };
export type ReadingResult =
  | { ok: true; id: string; meterId: string; duplicate?: true }
  | { ok: false; code: "required" | "invalid" | "meterNotFound" | "meterAmbiguous" | "conflict"; field: string; value?: string };

/** Datum aus Import/API: YYYY-MM-DD (auch mit Uhrzeit) oder TT.MM.JJJJ. Mitternacht UTC, ungültig → null. */
export function parseDay(v: string): Date | null {
  const s = v.trim();
  const de = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const parts = de ? [Number(de[3].length === 2 ? `20${de[3]}` : de[3]), Number(de[2]), Number(de[1])] : iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : null;
  if (!parts) return null;
  const [y, m, d] = parts;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

const REASON_ALIASES: Record<string, (typeof READING_REASONS)[number]> = {
  jahresablesung: "JAHRESABLESUNG", jahr: "JAHRESABLESUNG", annual: "JAHRESABLESUNG",
  mieterwechsel: "MIETERWECHSEL", wohnungsübergabe: "MIETERWECHSEL", übergabe: "MIETERWECHSEL", "tenant change": "MIETERWECHSEL",
  eigentümerwechsel: "EIGENTUEMERWECHSEL", eigentuemerwechsel: "EIGENTUEMERWECHSEL",
  zählertausch: "ZAEHLERTAUSCH", zaehlertausch: "ZAEHLERTAUSCH", tausch: "ZAEHLERTAUSCH",
  zwischenablesung: "ZWISCHENABLESUNG", zwischen: "ZWISCHENABLESUNG", kontrolle: "ZWISCHENABLESUNG", interim: "ZWISCHENABLESUNG",
};

/** Ablesegrund aus Code oder deutschem Wort; leer → null, unbekannt → undefined. */
export function parseReason(v: string | null | undefined): (typeof READING_REASONS)[number] | null | undefined {
  const s = v?.trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if ((READING_REASONS as readonly string[]).includes(up)) return up as (typeof READING_REASONS)[number];
  return REASON_ALIASES[s.toLowerCase()];
}

/**
 * Zähler über Zählernummer oder Funk-ID (#146) finden, der am Ablesetag eingebaut war, optional nur im
 * Objekt. Höchstens zwei Treffer: mehr als einer heißt mehrdeutig (gleiche Nummer in zwei Objekten).
 */
export async function findMeters(tenantId: string, number: string, date: Date, propertyId?: string | null) {
  const n = number.trim();
  return prisma.meter.findMany({
    where: {
      tenantId,
      OR: [{ serialNo: { equals: n, mode: "insensitive" } }, { radioId: { equals: n, mode: "insensitive" } }],
      AND: [
        { OR: [{ installedAt: null }, { installedAt: { lte: date } }] },
        { OR: [{ removedAt: null }, { removedAt: { gte: date } }] },
        // Zähler der Einheiten oder direkt am Objekt (#162)
        ...(propertyId ? [{ OR: [{ propertyId }, { unit: { building: { propertyId } } }] }] : []),
      ],
    },
    select: { id: true },
    take: 2,
  });
}

/**
 * Eine Ablesung per Zählernummer/Funk-ID speichern (Import und API, #146). Gleicher Zähler, gleicher Tag,
 * gleicher Stand → nichts tun (Gateways dürfen erneut senden); anderer Stand am selben Tag → conflict.
 */
export async function recordReading(tenantId: string, input: ReadingInput, propertyId?: string | null): Promise<ReadingResult> {
  const number = String(input.meter ?? "").trim();
  if (!number) return { ok: false, code: "required", field: "meter" };
  const rawDate = String(input.date ?? "").trim();
  if (!rawDate) return { ok: false, code: "required", field: "date" };
  const date = parseDay(rawDate);
  if (!date || date.getTime() > Date.now() + 86_400_000) return { ok: false, code: "invalid", field: "date", value: rawDate };
  const rawValue = String(input.value ?? "").trim();
  if (!rawValue) return { ok: false, code: "required", field: "value" };
  const value = typeof input.value === "number" ? input.value : parseDecimal(rawValue);
  if (!Number.isFinite(value) || value < 0) return { ok: false, code: "invalid", field: "value", value: rawValue };
  const reason = parseReason(input.reason == null ? null : String(input.reason));
  if (reason === undefined) return { ok: false, code: "invalid", field: "reason", value: String(input.reason) };

  const meters = await findMeters(tenantId, number, date, propertyId);
  if (meters.length === 0) return { ok: false, code: "meterNotFound", field: "meter", value: number };
  if (meters.length > 1) return { ok: false, code: "meterAmbiguous", field: "meter", value: number };
  const meterId = meters[0].id;

  const same = await prisma.meterReading.findFirst({ where: { tenantId, meterId, date }, select: { id: true, value: true } });
  if (same) {
    return Math.abs(Number(same.value) - value) < 0.0005
      ? { ok: true, id: same.id, meterId, duplicate: true }
      : { ok: false, code: "conflict", field: "value", value: rawValue };
  }
  const note = input.note == null ? null : String(input.note).trim() || null;
  const created = await prisma.meterReading.create({ data: { tenantId, meterId, date, value, reason, note }, select: { id: true } });
  return { ok: true, id: created.id, meterId };
}
