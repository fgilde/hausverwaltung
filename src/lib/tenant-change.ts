// Mieterwechsel (Issue 06): Kündigungstermin, Checkliste, Leerstand und Übergabeprotokoll mit Zählerständen.

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Ostersonntag (Gauß/Anonymous Gregorian) als UTC-Datum. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(year, month - 1, day);
}

/** Bundesweite gesetzliche Feiertage (ohne landesrechtliche). */
export function federalHolidays(year: number): Set<string> {
  const e = easterSunday(year);
  const off = (n: number) => ymd(new Date(+e + n * 86_400_000));
  return new Set([
    `${year}-01-01`,
    off(-2),
    off(1),
    `${year}-05-01`,
    off(39),
    off(50),
    `${year}-10-03`,
    `${year}-12-25`,
    `${year}-12-26`,
  ]);
}

/**
 * Werktag im Sinne von § 573c BGB: Montag bis Samstag ohne bundesweite Feiertage. Der Samstag zählt bei der
 * Karenzzeit mit (BGH VIII ZR 206/04); anders als bei der Mietzahlung nach § 556b.
 */
export function isWorkday(d: Date): boolean {
  const wd = d.getUTCDay();
  return (
    wd !== 0 && !federalHolidays(d.getUTCFullYear()).has(ymd(d))
  );
}

/** Gesetzliche Kündigungsfrist des Mieters in Monaten; gilt, wenn am Vertrag keine steht (#362) */
export const DEFAULT_NOTICE_MONTHS = 3;

/**
 * Ende des Mietverhältnisses bei Kündigung durch den Mieter (§ 573c Abs. 1 BGB): Zugang spätestens
 * am dritten Werktag eines Monats → Ablauf des übernächsten Monats; sonst ein Monat später.
 * `months` = Kündigungsfrist in Monaten (gesetzlich 3).
 */
export function noticeEnd(received: Date, months = DEFAULT_NOTICE_MONTHS): Date {
  const y = received.getUTCFullYear();
  const m = received.getUTCMonth();
  let workdays = 0;
  let third: Date | null = null;
  for (let day = 1; day <= 31 && !third; day++) {
    const d = utc(y, m, day);
    if (d.getUTCMonth() !== m) break;
    if (!isWorkday(d)) continue;
    // Fiele der dritte Werktag auf einen Samstag, läuft die Karenzzeit erst am nächsten Werktag ab (§ 193 BGB)
    if (d.getUTCDay() === 6 && workdays === 2) continue;
    if (++workdays === 3) third = d;
  }
  const inTime = third != null && received <= third;
  // Monat des Zugangs zählt mit, wenn rechtzeitig: Ende = letzter Tag von Monat m + months - 1
  const endMonth = m + months - (inTime ? 1 : 0);
  return utc(y, endMonth + 1, 0);
}

export const PHASES = [
  "KUENDIGUNG",
  "AUSZUG",
  "LEERSTAND",
  "EINZUG",
  "NACHLAUF",
] as const;
export type Phase = (typeof PHASES)[number];

/** Bezugstermin für die Fälligkeit eines Checklistenpunkts. */
type Anchor = "received" | "moveOut" | "moveIn";
export type ChecklistItem = {
  phase: Phase;
  key: string;
  anchor: Anchor;
  days: number;
};

/** Standard-Checkliste; Texte über die Übersetzung `tenantChange.item.<key>`. */
export const CHECKLIST: ChecklistItem[] = [
  { phase: "KUENDIGUNG", key: "confirmNotice", anchor: "received", days: 7 },
  { phase: "KUENDIGUNG", key: "preInspection", anchor: "received", days: 21 },
  { phase: "KUENDIGUNG", key: "listing", anchor: "received", days: 14 },
  { phase: "AUSZUG", key: "protocolOut", anchor: "moveOut", days: 0 },
  { phase: "AUSZUG", key: "meterSuppliers", anchor: "moveOut", days: 7 },
  { phase: "AUSZUG", key: "stopCharges", anchor: "moveOut", days: 0 },
  { phase: "AUSZUG", key: "newAddress", anchor: "moveOut", days: 0 },
  { phase: "LEERSTAND", key: "renovation", anchor: "moveOut", days: 14 },
  { phase: "EINZUG", key: "contract", anchor: "moveIn", days: -7 },
  { phase: "EINZUG", key: "protocolIn", anchor: "moveIn", days: 0 },
  { phase: "EINZUG", key: "wohnungsgeber", anchor: "moveIn", days: 14 },
  { phase: "NACHLAUF", key: "statementNote", anchor: "moveOut", days: 30 },
  { phase: "NACHLAUF", key: "depositSettlement", anchor: "moveOut", days: 180 },
];

export type ChangeDates = {
  received: Date | null;
  moveOut: Date | null;
  moveIn: Date | null;
};

/** Fälligkeit eines Punkts; ohne Einzugstermin gilt der Tag nach dem Auszug. */
export function dueFor(item: ChecklistItem, d: ChangeDates): Date | null {
  const base =
    item.anchor === "received"
      ? d.received
      : item.anchor === "moveOut"
        ? d.moveOut
        : (d.moveIn ?? (d.moveOut ? new Date(+d.moveOut + 86_400_000) : null));
  return base ? new Date(+base + item.days * 86_400_000) : null;
}

/** Aktuelle Phase: erste mit offenen Punkten, sonst abgeschlossen (null). */
export function currentPhase(
  tasks: { phase: string | null; done: boolean }[],
): Phase | null {
  return (
    PHASES.find((p) => tasks.some((t) => t.phase === p && !t.done)) ?? null
  );
}

/** Leerstandstage zwischen Auszug und Einzug (ohne beide Tage); ohne Einzug bis heute. */
export function vacancyDays(
  moveOut: Date | null,
  moveIn: Date | null,
  now: Date,
): number {
  if (!moveOut) return 0;
  const end = moveIn ?? now;
  return Math.max(
    0,
    Math.round((+end - +moveOut) / 86_400_000) - (moveIn ? 1 : 0),
  );
}

/** Entgangene Kaltmiete für Leerstandstage (Monatsmiete × 12 / 365 je Tag). */
export const lostRent = (rentCold: number, days: number) =>
  Math.round(((rentCold * 12) / 365) * days * 100) / 100;

// ---------- Übergabeprotokoll ----------

export const RATINGS = ["NEU", "GUT", "GEBRAUCHT", "MANGEL"] as const;
export type Rating = (typeof RATINGS)[number];
export const DEFAULT_PARTS = [
  "Wände/Decke",
  "Boden",
  "Fenster",
  "Türen",
  "Heizkörper",
  "Sanitär",
  "Elektro",
];
export const DEFAULT_ROOMS = [
  "Flur",
  "Wohnzimmer",
  "Schlafzimmer",
  "Küche",
  "Bad",
];

export type ProtocolItem = {
  part: string;
  rating: Rating | "";
  note: string;
  ticketId?: string | null;
};
export type ProtocolRoom = { name: string; items: ProtocolItem[] };
export type ProtocolKey = {
  kind: string;
  number: string;
  count: number;
  returned: number | null;
};

export const defaultRooms = (): ProtocolRoom[] =>
  DEFAULT_ROOMS.map((name) => ({
    name,
    items: DEFAULT_PARTS.map((part) => ({ part, rating: "", note: "" })),
  }));

const s = (v: unknown, max = 500) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const int = (v: unknown) =>
  Number.isFinite(Number(v)) && v !== "" && v != null
    ? Math.max(0, Math.min(999, Math.trunc(Number(v))))
    : null;

/** Räume aus dem Formular (JSON) prüfen und begrenzen; unbekannte Bewertungen werden leer. */
export function parseRooms(json: string): ProtocolRoom[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).flatMap((r) => {
    const name = s(r?.name, 80);
    if (!name) return [];
    const items = (Array.isArray(r?.items) ? r.items : [])
      .slice(0, 40)
      .flatMap((i: Record<string, unknown>) => {
        const part = s(i?.part, 80);
        if (!part) return [];
        const rating = (RATINGS as readonly string[]).includes(
          String(i?.rating),
        )
          ? (i.rating as Rating)
          : "";
        return [
          {
            part,
            rating,
            note: s(i?.note),
            ticketId: typeof i?.ticketId === "string" ? i.ticketId : null,
          },
        ];
      });
    return [{ name, items }];
  });
}

/** Schlüssel aus dem Formular (JSON). */
export function parseKeys(json: string): ProtocolKey[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30).flatMap((k) => {
    const kind = s(k?.kind, 80);
    if (!kind) return [];
    return [
      {
        kind,
        number: s(k?.number, 40),
        count: int(k?.count) ?? 1,
        returned: int(k?.returned),
      },
    ];
  });
}

/** Einzugsprotokoll aus dem letzten Auszugsprotokoll vorbelegen: gleiche Räume/Bauteile und Bewertungen, Notizen nur bei Mängeln. */
export function prefillFrom(rooms: ProtocolRoom[], keys: ProtocolKey[]) {
  return {
    rooms: rooms.map((r) => ({
      name: r.name,
      items: r.items.map((i) => ({
        part: i.part,
        rating: i.rating,
        note: i.rating === "MANGEL" ? i.note : "",
      })),
    })),
    keys: keys.map((k) => ({
      kind: k.kind,
      number: k.number,
      count: k.returned ?? k.count,
      returned: null,
    })),
  };
}

export type ProtocolMeter = {
  meterId: string;
  value: number | null;
  readingId?: string | null;
  photoId?: string | null;
};

/** Zählerstände aus dem Formular: Felder meter.<id> = Stand (Dezimalkomma erlaubt), nur bekannte Zähler. */
export function parseMeterValues(
  entries: [string, unknown][],
  meterIds: string[],
): { meterId: string; value: number }[] | { error: string } {
  const out: { meterId: string; value: number }[] = [];
  for (const [k, v] of entries) {
    if (!k.startsWith("meter.")) continue;
    const meterId = k.slice(6);
    const raw = String(v ?? "").trim();
    if (!raw || !meterIds.includes(meterId)) continue;
    const value = Number(raw.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(value) || value < 0)
      return { error: `Ungültiger Zählerstand: ${raw}` };
    out.push({ meterId, value: Math.round(value * 1000) / 1000 });
  }
  return out;
}

/** Mängel des Protokolls (Bewertung MANGEL). */
export const defects = (rooms: ProtocolRoom[]) =>
  rooms.flatMap((r) =>
    r.items
      .filter((i) => i.rating === "MANGEL")
      .map((i) => ({ room: r.name, ...i })),
  );
