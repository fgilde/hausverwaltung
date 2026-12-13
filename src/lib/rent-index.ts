// Mietspiegel (Issue 04): ortsübliche Vergleichsmiete nach § 558a BGB aus einem Mietspiegelfeld.

export const LOCATIONS = ["EINFACH", "MITTEL", "GUT"] as const;
export type Location = (typeof LOCATIONS)[number];

/** Feld des Mietspiegels: Spanne in €/m² für Baujahr, Größe und Wohnlage; leere Grenzen = beliebig. */
export type RentIndexFieldLike = {
  yearFrom: number | null;
  yearTo: number | null;
  areaFrom: unknown;
  areaTo: unknown;
  location: string | null;
  low: unknown;
  mid: unknown;
  high: unknown;
};

export type UnitTraits = { buildYear: number | null; area: number; location: string | null };

const de = (x: number) => x.toLocaleString("de-DE");
const n = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** Passendes Feld: alle angegebenen Grenzen müssen passen; ein Feld für genau diese Wohnlage geht einem ohne Lage vor. */
export function findRentIndexField<F extends RentIndexFieldLike>(fields: F[], u: UnitTraits): F | null {
  const fits = (f: F) => {
    const af = n(f.areaFrom);
    const at = n(f.areaTo);
    if (f.yearFrom != null && (u.buildYear == null || u.buildYear < f.yearFrom)) return false;
    if (f.yearTo != null && (u.buildYear == null || u.buildYear > f.yearTo)) return false;
    if (af != null && u.area < af) return false;
    if (at != null && u.area >= at) return false; // Obergrenze ausschließlich: 40–60, 60–90 …
    if (f.location && f.location !== u.location) return false;
    return true;
  };
  return fields.filter(fits).sort((a, b) => Number(!!b.location) - Number(!!a.location))[0] ?? null;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export const MODIFIER_KINDS = ["PROZENT", "EUR_M2"] as const;

/** Zu-/Abschlag eines Mietspiegels; low/high = zulässige Spanne, beide null = freier Wert. */
export type RentIndexModifierLike = { label: string; group: string | null; kind: string; low: unknown; high: unknown };
/** Für eine Einheit gewählter Zu-/Abschlag mit Wert. */
export type AppliedModifier = { label: string; kind: string; value: number };

/** Gewählte Merkmale der Einheit ({ Bezeichnung: Wert }) mit den Merkmalen des Mietspiegels abgleichen. */
export function appliedModifiers(mods: RentIndexModifierLike[], chosen: unknown): AppliedModifier[] {
  const c = chosen && typeof chosen === "object" ? (chosen as Record<string, unknown>) : {};
  return mods.flatMap((m) => {
    const v = c[m.label];
    return v == null || v === "" || !Number.isFinite(Number(v)) ? [] : [{ label: m.label, kind: m.kind, value: Number(v) }];
  });
}

/** Wert innerhalb der Spanne des Merkmals (Grenzen in beliebiger Reihenfolge, z. B. -5 bis -3)? */
export function modifierInRange(m: RentIndexModifierLike, v: number): boolean {
  const lo = n(m.low);
  const hi = n(m.high);
  if (lo == null && hi == null) return true;
  const a = Math.min(lo ?? hi!, hi ?? lo!);
  const b = Math.max(lo ?? hi!, hi ?? lo!);
  return v >= a - 1e-9 && v <= b + 1e-9;
}

/**
 * Vergleichsmiete der Einheit: Spanne je m² zuzüglich Zu-/Abschlägen in €/m², darauf die Zu-/Abschläge in
 * Prozent (gewählte Merkmale und freier Zuschlag der Einheit), und als Monatsbetrag.
 */
export function comparativeRent(f: RentIndexFieldLike, area: number, adjustPct: number | null, mods: AppliedModifier[] = []) {
  const eur = mods.filter((m) => m.kind === "EUR_M2").reduce((s, m) => s + m.value, 0);
  const pct = (adjustPct ?? 0) + mods.filter((m) => m.kind === "PROZENT").reduce((s, m) => s + m.value, 0);
  const k = 1 + pct / 100;
  const at = (x: unknown) => r2((Number(x) + eur) * k);
  const perM2 = { low: at(f.low), mid: at(f.mid), high: at(f.high) };
  return { perM2, monthly: { low: r2(perM2.low * area), mid: r2(perM2.mid * area), high: r2(perM2.high * area) } };
}

/**
 * Vorschlag für die neue Kaltmiete: bis zum Mittelwert der Spanne, höchstens bis zur Kappungsgrenze;
 * null, wenn die Miete schon darüber liegt. Auf volle Cent abgerundet.
 */
export function suggestRent(current: number, compMid: number, capMax: number | null): number | null {
  const target = Math.floor(Math.min(compMid, capMax ?? Infinity) * 100) / 100;
  return target > current + 0.005 ? target : null;
}

/** Begründungstext für das Erhöhungsverlangen (Bezug auf das Mietspiegelfeld). */
export function rentIndexReason(o: {
  indexName: string;
  qualified: boolean;
  field: RentIndexFieldLike;
  traits: UnitTraits;
  adjustPct: number | null;
  modifiers?: AppliedModifier[];
  perM2: { low: number; mid: number; high: number };
  newPerM2: number;
  fmt: (x: number) => string;
}): string {
  const f = o.field;
  const parts = [
    f.yearFrom != null || f.yearTo != null ? `Baujahr ${f.yearFrom ?? "…"}–${f.yearTo ?? "…"}` : null,
    n(f.areaFrom) != null || n(f.areaTo) != null ? `Wohnfläche ${de(n(f.areaFrom) ?? 0)}–${n(f.areaTo) != null ? de(n(f.areaTo)!) : "…"} m²` : null,
    f.location ? `Wohnlage ${f.location.toLowerCase()}` : null,
  ].filter(Boolean);
  const sign = (x: number) => (x > 0 ? "+" : x < 0 ? "−" : "±");
  const adj = [
    ...(o.modifiers ?? []).map((m) => `${m.label} ${sign(m.value)}${m.kind === "EUR_M2" ? `${o.fmt(Math.abs(m.value))}/m²` : `${de(Math.abs(m.value))} %`}`),
    ...(o.adjustPct ? [`${sign(o.adjustPct)}${de(Math.abs(o.adjustPct))} %`] : []),
  ];
  return [
    `Zur Begründung beziehe ich mich auf den ${o.qualified ? "qualifizierten " : ""}Mietspiegel „${o.indexName}“ (§ 558a Abs. 2 Nr. 1 BGB).`,
    `Die Wohnung (${de(o.traits.area)} m²${o.traits.buildYear ? `, Baujahr ${o.traits.buildYear}` : ""}) fällt in das Feld ${parts.join(", ") || "laut Mietspiegel"} mit einer Spanne von ${o.fmt(o.perM2.low)} bis ${o.fmt(o.perM2.high)} je m² (Mittelwert ${o.fmt(o.perM2.mid)})${adj.length ? `, einschließlich Zu-/Abschlägen (${adj.join("; ")})` : ""}.`,
    `Die verlangte Miete von ${o.fmt(o.newPerM2)} je m² liegt innerhalb dieser Spanne.`,
  ].join(" ");
}

const HEAD = ["baujahr_von", "baujahr_bis", "flaeche_von", "flaeche_bis", "lage", "min", "mittel", "max"];

/**
 * Mietspiegel-CSV (Semikolon, Kopfzeile wie HEAD, Dezimalkomma erlaubt). Leere Zellen = beliebig.
 * Optional danach ein zweiter Block mit Kopfzeile MOD_HEAD: Zu-/Abschl\u00E4ge (art prozent oder eur_m2,
 * von/bis = Spanne, beide leer = freier Wert). Liefert Felder und Merkmale oder den ersten Fehler mit Zeilennummer.
 */
export function parseRentIndexCsv(
  text: string,
): { fields: RentIndexFieldLike[]; modifiers: RentIndexModifierLike[] } | { error: string } {
  const all = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l, i) => ({ l, no: i + 1 })).filter((x) => x.l.replace(/;/g, "").trim());
  if (!all.length) return { error: "Datei ist leer" };
  const split = all.findIndex((x) => x.l.split(";")[0].trim().toLowerCase() === "merkmal");
  const modifiers: RentIndexModifierLike[] = [];
  if (split >= 0) {
    const r = parseModifiers(all.slice(split));
    if ("error" in r) return r;
    modifiers.push(...r.modifiers);
  }
  const lines = (split >= 0 ? all.slice(0, split) : all).map((x) => x.l);
  if (!lines.length) return { error: "Keine Felder in der Datei" };
  const head = lines[0].split(";").map((h) => h.trim().toLowerCase());
  const missing = HEAD.filter((h) => !head.includes(h));
  if (missing.length) return { error: `Spalten fehlen: ${missing.join(", ")}` };
  const col = (cells: string[], h: string) => (cells[head.indexOf(h)] ?? "").trim();
  const num = (s: string) => (s ? Number(s.replace(/\./g, s.includes(",") ? "" : ".").replace(",", ".")) : null);
  const fields: RentIndexFieldLike[] = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const c = line.split(";");
    const loc = col(c, "lage").toUpperCase();
    const f = {
      yearFrom: num(col(c, "baujahr_von")),
      yearTo: num(col(c, "baujahr_bis")),
      areaFrom: num(col(c, "flaeche_von")),
      areaTo: num(col(c, "flaeche_bis")),
      location: loc || null,
      low: num(col(c, "min")),
      mid: num(col(c, "mittel")),
      high: num(col(c, "max")),
    };
    const row = i + 2;
    if (f.location && !(LOCATIONS as readonly string[]).includes(f.location)) return { error: `Zeile ${row}: Lage muss einfach, mittel oder gut sein` };
    if ([f.yearFrom, f.yearTo, f.areaFrom, f.areaTo].some((x) => x != null && !Number.isFinite(x))) return { error: `Zeile ${row}: ungültige Zahl` };
    if (f.low == null || f.mid == null || f.high == null || ![f.low, f.mid, f.high].every(Number.isFinite)) return { error: `Zeile ${row}: min, mittel und max sind Pflicht` };
    if (!(f.low <= f.mid && f.mid <= f.high)) return { error: `Zeile ${row}: min ≤ mittel ≤ max` };
    fields.push(f);
  }
  return fields.length ? { fields, modifiers } : { error: "Keine Felder in der Datei" };
}

const MOD_HEAD = ["merkmal", "gruppe", "art", "von", "bis"];

function parseModifiers(lines: { l: string; no: number }[]): { modifiers: RentIndexModifierLike[] } | { error: string } {
  const head = lines[0].l.split(";").map((h) => h.trim().toLowerCase());
  const missing = MOD_HEAD.filter((h) => !head.includes(h));
  if (missing.length) return { error: `Zeile ${lines[0].no}: Spalten fehlen: ${missing.join(", ")}` };
  const col = (cells: string[], h: string) => (cells[head.indexOf(h)] ?? "").trim();
  const num = (s: string) => (s ? Number(s.replace(/\s/g, "").replace(",", ".")) : null);
  const out: RentIndexModifierLike[] = [];
  for (const { l, no } of lines.slice(1)) {
    const c = l.split(";");
    const label = col(c, "merkmal");
    const kind = col(c, "art").toUpperCase();
    const low = num(col(c, "von"));
    const high = num(col(c, "bis"));
    if (!label) return { error: `Zeile ${no}: Merkmal fehlt` };
    if (out.some((m) => m.label === label)) return { error: `Zeile ${no}: Merkmal „${label}“ doppelt` };
    if (!(MODIFIER_KINDS as readonly string[]).includes(kind)) return { error: `Zeile ${no}: Art muss prozent oder eur_m2 sein` };
    if ([low, high].some((x) => x != null && !Number.isFinite(x))) return { error: `Zeile ${no}: ungültige Zahl` };
    out.push({ label, group: col(c, "gruppe") || null, kind, low, high });
  }
  return { modifiers: out };
}
