import "server-only";
import { prisma } from "@/lib/prisma";
import { parseKey } from "@/lib/cost-account";

export const KEY_METHODS = ["AREA", "HEATING_AREA", "ROOMS", "UNITS", "PERSONS", "CONSUMPTION", "MEA", "KEY"] as const;
type KeyMethod = (typeof KEY_METHODS)[number] | "CUSTOM";

export type KeyFields = {
  method: KeyMethod; keyId: string | null; method2: (typeof KEY_METHODS)[number] | null; key2Id: string | null; share1Pct: number | null;
};

/**
 * Schlüsselfelder eines Formulars: method (auch „KEY:<id>“), method2, share1Pct. Eigene Schlüssel
 * müssen zum Objekt gehören; ohne Objekt (Kontenplan) sind nur Standardschlüssel erlaubt.
 */
export async function parseKeyFields(
  fd: FormData, tenantId: string, propertyId: string | null, opts: { allowCustom?: boolean; prefix?: string } = {},
): Promise<{ data: KeyFields } | { error: string }> {
  const name = (n: string) => `${opts.prefix ?? ""}${n}`;
  const first = parseKey(String(fd.get(name("method")) ?? ""));
  if (!first) return { error: "Schlüssel fehlt" };
  const allowed: readonly string[] = opts.allowCustom ? [...KEY_METHODS, "CUSTOM"] : KEY_METHODS;
  if (!allowed.includes(first.method)) return { error: "Unbekannter Schlüssel" };
  const second = parseKey(String(fd.get(name("method2")) ?? ""));
  if (second && !(KEY_METHODS as readonly string[]).includes(second.method)) return { error: "Unbekannter Schlüssel" };
  const ids = [first.keyId, second?.keyId].filter((x): x is string => !!x);
  if (ids.length) {
    if (!propertyId) return { error: "Eigene Schlüssel gibt es nur im Objekt" };
    const n = await prisma.allocationKey.count({ where: { tenantId, propertyId, id: { in: ids } } });
    if (n !== new Set(ids).size) return { error: "Schlüssel gehört nicht zum Objekt" };
  }
  const rawPct = String(fd.get(name("share1Pct")) ?? "").trim();
  const pct = rawPct ? Number(rawPct) : null;
  if (pct != null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) return { error: "Anteil muss zwischen 0 und 100 liegen" };
  if (second && first.method === "CUSTOM") return { error: "Festanteile lassen sich nicht mit einem zweiten Schlüssel kombinieren" };
  return {
    data: {
      method: first.method as KeyMethod,
      keyId: first.keyId,
      method2: (second?.method as KeyFields["method2"]) ?? null,
      key2Id: second?.keyId ?? null,
      share1Pct: second ? (pct ?? 50) : null,
    },
  };
}

/** § 35a-Felder: s35aKind ("" = keine) und s35aAmount (Arbeitskosten, leer = ganzer Betrag). */
export function parseS35a(fd: FormData): { s35aKind: "DIENSTLEISTUNG" | "HANDWERKER" | null; s35aAmount: number | null } | { error: string } {
  const k = String(fd.get("s35aKind") ?? "");
  const kind = k === "DIENSTLEISTUNG" || k === "HANDWERKER" ? k : null;
  const raw = String(fd.get("s35aAmount") ?? "").trim().replace(",", ".");
  const amount = kind && raw ? Number(raw) : null;
  if (amount != null && !Number.isFinite(amount)) return { error: "Arbeitskosten: ungültige Zahl" };
  return { s35aKind: kind, s35aAmount: amount };
}
