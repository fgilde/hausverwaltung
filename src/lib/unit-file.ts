// Wohnungsakte (Issue 07): Ausstattung, Maßnahmen-Zeitleiste und Kostensummen.

export const MEASURE_KINDS = [
  "INSTANDHALTUNG",
  "INSTANDSETZUNG",
  "MODERNISIERUNG",
  "RENOVIERUNG",
  "EINBAU",
] as const;
export const MEASURE_TAX = ["SOFORT", "VERTEILT", "HERSTELLUNG"] as const;

/** Ende nicht vor Beginn; „verteilt“ braucht 2–5 Jahre (§ 82b EStDV). */
export function measureError(m: { startDate: Date; endDate?: Date | null; tax?: string | null; spreadYears?: number | null }): string | null {
  if (m.endDate && m.endDate < m.startDate) return "Ende liegt vor dem Beginn";
  if (m.tax === "VERTEILT" && !(Number.isInteger(m.spreadYears) && m.spreadYears! >= 2 && m.spreadYears! <= 5))
    return "Verteilung auf 2 bis 5 Jahre (§ 82b EStDV)";
  return null;
}

type FeatureType = "bool" | "year" | "text" | "number" | "date" | "select";
export type FeatureDef = {
  key: string;
  type: FeatureType;
  group: string;
  options?: readonly string[];
};

/** Strukturierte Ausstattung (dieselben Merkmale braucht der Mietspiegel und das Inserat). Texte: unitFile.feature.<key>. */
export const FEATURES: FeatureDef[] = [
  { group: "bath", key: "bathWindow", type: "bool" },
  { group: "bath", key: "shower", type: "bool" },
  { group: "bath", key: "bathtub", type: "bool" },
  { group: "bath", key: "guestWc", type: "bool" },
  { group: "bath", key: "bathYear", type: "year" },
  { group: "kitchen", key: "fittedKitchen", type: "bool" },
  { group: "kitchen", key: "kitchenYear", type: "year" },
  {
    group: "rooms",
    key: "flooring",
    type: "select",
    options: [
      "PARKETT",
      "LAMINAT",
      "VINYL",
      "FLIESEN",
      "TEPPICH",
      "DIELEN",
      "GEMISCHT",
    ],
  },
  {
    group: "rooms",
    key: "balcony",
    type: "select",
    options: ["KEIN", "BALKON", "LOGGIA", "TERRASSE", "GARTEN"],
  },
  { group: "rooms", key: "cellar", type: "bool" },
  {
    group: "rooms",
    key: "parking",
    type: "select",
    options: ["KEIN", "STELLPLATZ", "GARAGE", "TIEFGARAGE"],
  },
  { group: "rooms", key: "elevator", type: "bool" },
  {
    group: "technics",
    key: "heating",
    type: "select",
    options: [
      "ZENTRAL",
      "ETAGE",
      "FERNWAERME",
      "WAERMEPUMPE",
      "EINZELOFEN",
      "SONSTIGE",
    ],
  },
  {
    group: "technics",
    key: "hotWater",
    type: "select",
    options: ["ZENTRAL", "DURCHLAUFERHITZER", "BOILER", "WAERMEPUMPE"],
  },
  {
    group: "technics",
    key: "glazing",
    type: "select",
    options: ["EINFACH", "ZWEIFACH", "DREIFACH"],
  },
  { group: "technics", key: "windowYear", type: "year" },
  { group: "technics", key: "electricsYear", type: "year" },
  {
    group: "energy",
    key: "energyType",
    type: "select",
    options: ["BEDARF", "VERBRAUCH"],
  },
  { group: "energy", key: "energyValue", type: "number" },
  {
    group: "energy",
    key: "energyClass",
    type: "select",
    options: ["A+", "A", "B", "C", "D", "E", "F", "G", "H"],
  },
  { group: "energy", key: "energySource", type: "text" },
  { group: "energy", key: "energyValidUntil", type: "date" },
];
export const FEATURE_GROUPS = [
  "bath",
  "kitchen",
  "rooms",
  "technics",
  "energy",
] as const;

export type Features = Record<string, string | number | boolean>;

/** Hausakte: Merkmale, die für das ganze Gebäude gelten. */
export const PROPERTY_FEATURE_GROUPS = ["technics", "energy"] as const;
/** Am Haus gepflegt und an die Einheiten vererbt, solange die Einheit selbst nichts angibt. */
export const INHERITED_GROUPS = ["energy"] as const;

/** Merkmale der Einheit, ergänzt um die vererbten Gruppen des Hauses; inherited = Gruppen, die vom Haus kommen. */
export function withHouseFeatures(unit: Features, house: Features) {
  const out: Features = { ...unit };
  const inherited: string[] = [];
  for (const g of INHERITED_GROUPS) {
    const keys = FEATURES.filter((f) => f.group === g).map((f) => f.key);
    if (keys.some((k) => unit[k] != null)) continue;
    if (!keys.some((k) => house[k] != null)) continue;
    for (const k of keys) if (house[k] != null) out[k] = house[k];
    inherited.push(g);
  }
  return { features: out, inherited };
}

/** Ausstattung aus dem Formular (Felder f.<key>) lesen; leere Felder entfallen, Werte werden geprüft. */
export function parseFeatures(
  get: (k: string) => string | null,
): Features | { error: string } {
  const out: Features = {};
  const year = new Date().getFullYear();
  for (const f of FEATURES) {
    const raw = (get(`f.${f.key}`) ?? "").trim();
    if (!raw) continue;
    if (f.type === "bool") {
      if (raw === "1" || raw === "0") out[f.key] = raw === "1";
    } else if (f.type === "year") {
      const y = Number(raw);
      if (!Number.isInteger(y) || y < 1800 || y > year + 1)
        return { error: `${f.key}: Jahr zwischen 1800 und ${year + 1}` };
      out[f.key] = y;
    } else if (f.type === "number") {
      const n = Number(raw.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 10000)
        return { error: `${f.key}: ungültige Zahl` };
      out[f.key] = n;
    } else if (f.type === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw))
        return { error: `${f.key}: ungültiges Datum` };
      out[f.key] = raw;
    } else if (f.type === "select") {
      if (!f.options!.includes(raw))
        return { error: `${f.key}: ungültiger Wert` };
      out[f.key] = raw;
    } else out[f.key] = raw.slice(0, 120);
  }
  return out;
}

/** Energieausweis abgelaufen bzw. fehlt für ein Inserat (§ 87 GEG verlangt Angaben im Inserat). */
export function energyCertStatus(
  f: Features,
  now: Date,
): "MISSING" | "EXPIRED" | "OK" {
  if (!f.energyType || f.energyValue == null) return "MISSING";
  if (
    typeof f.energyValidUntil === "string" &&
    new Date(`${f.energyValidUntil}T00:00:00Z`) < now
  )
    return "EXPIRED";
  return "OK";
}

export type MeasureLike = {
  kind: string;
  startDate: Date;
  costs: { amount: unknown }[];
};

const cents = (x: number) => Math.round(x * 100) / 100;
export const measureTotal = (m: { costs: { amount: unknown }[] }) =>
  cents(m.costs.reduce((s, c) => s + Number(c.amount), 0));

/** Zeitleiste: Summe je Jahr (absteigend) und je Art. */
export function timeline(measures: MeasureLike[]) {
  const years = new Map<
    number,
    { total: number; byKind: Record<string, number>; count: number }
  >();
  for (const m of measures) {
    const y = m.startDate.getUTCFullYear();
    const e = years.get(y) ?? { total: 0, byKind: {}, count: 0 };
    const sum = measureTotal(m);
    e.total = cents(e.total + sum);
    e.byKind[m.kind] = cents((e.byKind[m.kind] ?? 0) + sum);
    e.count++;
    years.set(y, e);
  }
  return [...years.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, e]) => ({ year, ...e }));
}

/** Verteilung nach § 82b EStDV: jährlicher Betrag bei 2–5 Jahren. */
export function spreadPerYear(total: number, years: number | null) {
  if (!years || years < 2 || years > 5) return null;
  return cents(total / years);
}
