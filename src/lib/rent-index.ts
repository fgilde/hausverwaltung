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

/** Vergleichsmiete der Einheit: Spanne je m² mit Zu-/Abschlag in Prozent, und als Monatsbetrag. */
export function comparativeRent(f: RentIndexFieldLike, area: number, adjustPct: number | null) {
  const k = 1 + (adjustPct ?? 0) / 100;
  const perM2 = { low: r2(Number(f.low) * k), mid: r2(Number(f.mid) * k), high: r2(Number(f.high) * k) };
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

/**
 * Was die Höhe der neuen Miete begrenzt: Mietspiegel (Mittelwert) oder Kappungsgrenze, je nachdem, was niedriger ist.
 * `reached`: die aktuelle Miete liegt schon dort oder darüber.
 */
export function rentLimit(current: number, compMid: number, capMax: number | null): { by: "MIETSPIEGEL" | "KAPPUNG"; reached: boolean } {
  return { by: capMax != null && capMax < compMid ? "KAPPUNG" : "MIETSPIEGEL", reached: suggestRent(current, compMid, capMax) == null };
}

/** Erhöhung in Prozent, eine Nachkommastelle. */
export const increasePct = (current: number, next: number): number | null => (current > 0 ? Math.round((next / current - 1) * 1000) / 10 : null);

/** Begründungstext für das Erhöhungsverlangen (Bezug auf das Mietspiegelfeld). */
export function rentIndexReason(o: {
  indexName: string;
  qualified: boolean;
  field: RentIndexFieldLike;
  traits: UnitTraits;
  adjustPct: number | null;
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
  return [
    `Zur Begründung beziehe ich mich auf den ${o.qualified ? "qualifizierten " : ""}Mietspiegel „${o.indexName}“ (§ 558a Abs. 2 Nr. 1 BGB).`,
    `Die Wohnung (${de(o.traits.area)} m²${o.traits.buildYear ? `, Baujahr ${o.traits.buildYear}` : ""}) fällt in das Feld ${parts.join(", ") || "laut Mietspiegel"} mit einer Spanne von ${o.fmt(o.perM2.low)} bis ${o.fmt(o.perM2.high)} je m² (Mittelwert ${o.fmt(o.perM2.mid)})${o.adjustPct ? `, einschließlich Zu-/Abschlägen von ${o.adjustPct > 0 ? "+" : ""}${o.adjustPct} %` : ""}.`,
    `Die verlangte Miete von ${o.fmt(o.newPerM2)} je m² liegt innerhalb dieser Spanne.`,
  ].join(" ");
}

const HEAD = ["baujahr_von", "baujahr_bis", "flaeche_von", "flaeche_bis", "lage", "min", "mittel", "max"];

/**
 * Mietspiegel-CSV (Semikolon, Kopfzeile wie HEAD, Dezimalkomma erlaubt). Leere Zellen = beliebig.
 * Liefert die Felder oder den ersten Fehler mit Zeilennummer.
 */
export function parseRentIndexCsv(text: string): { fields: RentIndexFieldLike[] } | { error: string } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { error: "Datei ist leer" };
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
  return fields.length ? { fields } : { error: "Keine Felder in der Datei" };
}
