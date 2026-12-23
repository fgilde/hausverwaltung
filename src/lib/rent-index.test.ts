import { describe, expect, it } from "vitest";
import { comparativeRent, findRentIndexField, increasePct, parseRentIndexCsv, rentIndexReason, rentLimit, suggestRent, type RentIndexFieldLike } from "./rent-index";

const f = (o: Partial<RentIndexFieldLike>): RentIndexFieldLike => ({ yearFrom: null, yearTo: null, areaFrom: null, areaTo: null, location: null, low: 6, mid: 7, high: 8, ...o });

describe("findRentIndexField", () => {
  const fields = [
    f({ yearFrom: 1949, yearTo: 1977, areaFrom: 40, areaTo: 60, low: 6.1, mid: 7.2, high: 8.3 }),
    f({ yearFrom: 1949, yearTo: 1977, areaFrom: 60, areaTo: 90, low: 5.9, mid: 6.8, high: 7.9 }),
    f({ yearFrom: 1949, yearTo: 1977, areaFrom: 60, areaTo: 90, location: "GUT", low: 6.5, mid: 7.4, high: 8.6 }),
  ];
  it("Baujahr und Fläche, Obergrenze ausschließlich", () => {
    expect(findRentIndexField(fields, { buildYear: 1965, area: 59.9, location: null })?.mid).toBe(7.2);
    expect(findRentIndexField(fields, { buildYear: 1965, area: 60, location: null })?.mid).toBe(6.8);
  });
  it("Feld mit passender Wohnlage geht vor", () => {
    expect(findRentIndexField(fields, { buildYear: 1965, area: 72, location: "GUT" })?.mid).toBe(7.4);
    expect(findRentIndexField(fields, { buildYear: 1965, area: 72, location: "MITTEL" })?.mid).toBe(6.8);
  });
  it("ohne Baujahr kein Feld mit Baujahrsgrenze", () => {
    expect(findRentIndexField(fields, { buildYear: null, area: 72, location: null })).toBeNull();
  });
});

describe("comparativeRent / suggestRent", () => {
  it("Spanne je m² mit Zuschlag und als Monatsbetrag", () => {
    expect(comparativeRent(f({ low: 6, mid: 7, high: 8 }), 70, 5)).toEqual({ perM2: { low: 6.3, mid: 7.35, high: 8.4 }, monthly: { low: 441, mid: 514.5, high: 588 } });
  });
  it("Vorschlag bis Mittelwert, höchstens Kappungsgrenze; keiner, wenn schon darüber", () => {
    expect(suggestRent(450, 514.5, null)).toBe(514.5);
    expect(suggestRent(450, 514.5, 500)).toBe(500);
    expect(suggestRent(520, 514.5, 600)).toBeNull();
    expect(rentLimit(450, 514.5, null)).toEqual({ by: "MIETSPIEGEL", reached: false });
    expect(rentLimit(450, 514.5, 500)).toEqual({ by: "KAPPUNG", reached: false });
    expect(rentLimit(520, 514.5, 600)).toEqual({ by: "MIETSPIEGEL", reached: true });
    expect(increasePct(450, 500)).toBe(11.1);
  });
});

describe("rentIndexReason", () => {
  it("nennt Mietspiegel, Feld, Spanne und verlangte Miete", () => {
    const s = rentIndexReason({ indexName: "Musterstadt 2025", qualified: true, field: f({ yearFrom: 1949, yearTo: 1977, areaFrom: 60, areaTo: 90 }), traits: { buildYear: 1965, area: 72, location: null }, adjustPct: null, perM2: { low: 6, mid: 7, high: 8 }, newPerM2: 7, fmt: (x) => x.toFixed(2) + " €" });
    expect(s).toContain("qualifizierten Mietspiegel „Musterstadt 2025“");
    expect(s).toContain("Baujahr 1949–1977, Wohnfläche 60–90 m²");
    expect(s).toContain("6.00 € bis 8.00 €");
  });
  it("schreibt Flächen mit Dezimalkomma", () => {
    const s = rentIndexReason({ indexName: "X", qualified: false, field: f({ areaFrom: 40.5, areaTo: 70 }), traits: { buildYear: null, area: 62.5, location: null }, adjustPct: null, perM2: { low: 6, mid: 7, high: 8 }, newPerM2: 7, fmt: String });
    expect(s).toContain("Die Wohnung (62,5 m²)");
    expect(s).toContain("Wohnfläche 40,5–70 m²");
  });
});

describe("parseRentIndexCsv", () => {
  it("liest Felder mit Dezimalkomma und leeren Grenzen", () => {
    const r = parseRentIndexCsv("baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max\n1949;1977;40;60;;6,10;7,20;8,30\n;1948;;;gut;5;6;7\n");
    expect(r).toEqual({ fields: [
      { yearFrom: 1949, yearTo: 1977, areaFrom: 40, areaTo: 60, location: null, low: 6.1, mid: 7.2, high: 8.3 },
      { yearFrom: null, yearTo: 1948, areaFrom: null, areaTo: null, location: "GUT", low: 5, mid: 6, high: 7 },
    ] });
  });
  it("Fehler mit Zeilennummer", () => {
    expect(parseRentIndexCsv("baujahr_von;min")).toEqual({ error: expect.stringContaining("Spalten fehlen") });
    expect(parseRentIndexCsv("baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max\n;;;;super;5;6;7")).toEqual({ error: "Zeile 2: Lage muss einfach, mittel oder gut sein" });
    expect(parseRentIndexCsv("baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max\n;;;;;8;6;7")).toEqual({ error: "Zeile 2: min ≤ mittel ≤ max" });
  });
});
