import { describe, expect, it } from "vitest";
import { appliedModifiers, modifierInRange, comparativeRent, findRentIndexField, parseRentIndexCsv, rentIndexReason, suggestRent, type RentIndexFieldLike } from "./rent-index";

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
    ], modifiers: [] });
  });
  it("Fehler mit Zeilennummer", () => {
    expect(parseRentIndexCsv("baujahr_von;min")).toEqual({ error: expect.stringContaining("Spalten fehlen") });
    expect(parseRentIndexCsv("baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max\n;;;;super;5;6;7")).toEqual({ error: "Zeile 2: Lage muss einfach, mittel oder gut sein" });
    expect(parseRentIndexCsv("baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max\n;;;;;8;6;7")).toEqual({ error: "Zeile 2: min ≤ mittel ≤ max" });
  });
});

describe("Zu-/Abschläge des Mietspiegels", () => {
  const csv = [
    "baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max",
    ";1948;;;mittel;7,29;9,43;11,57",
    "",
    "merkmal;gruppe;art;von;bis",
    "Personenaufzug;Ausstattung;eur_m2;0,30;0,30",
    "Oberkassel, Niederkassel, Carlstadt;Stadtquartier;prozent;5;15",
    "Lichtenbroich, Rath;Stadtquartier;prozent;-5;-3",
    "Untergeschoss;Ausstattung;eur_m2;;",
  ].join("\n");

  it("Import: Felder und Merkmale getrennt", () => {
    const r = parseRentIndexCsv(csv);
    if ("error" in r) throw new Error(r.error);
    expect(r.fields).toHaveLength(1);
    expect(r.modifiers.map((m) => [m.label, m.group, m.kind, m.low, m.high])).toEqual([
      ["Personenaufzug", "Ausstattung", "EUR_M2", 0.3, 0.3],
      ["Oberkassel, Niederkassel, Carlstadt", "Stadtquartier", "PROZENT", 5, 15],
      ["Lichtenbroich, Rath", "Stadtquartier", "PROZENT", -5, -3],
      ["Untergeschoss", "Ausstattung", "EUR_M2", null, null],
    ]);
  });

  it("Import: Fehler im Merkmalsblock mit Zeilennummer", () => {
    expect(parseRentIndexCsv(csv + "\nPersonenaufzug;;eur_m2;1;1")).toEqual({ error: "Zeile 9: Merkmal „Personenaufzug“ doppelt" });
    expect(parseRentIndexCsv(csv + "\nX;;euro;1;1")).toEqual({ error: "Zeile 9: Art muss prozent oder eur_m2 sein" });
  });

  it("Spanne in beliebiger Reihenfolge, frei ohne Grenzen", () => {
    const m = (low: number | null, high: number | null) => ({ label: "x", group: null, kind: "PROZENT", low, high });
    expect(modifierInRange(m(-5, -3), -4)).toBe(true);
    expect(modifierInRange(m(-5, -3), -2)).toBe(false);
    expect(modifierInRange(m(5, 15), 15)).toBe(true);
    expect(modifierInRange(m(null, null), -99)).toBe(true);
  });

  it("Vergleichsmiete: €/m² auf die Spanne, darauf Prozent", () => {
    const r = parseRentIndexCsv(csv);
    if ("error" in r) throw new Error(r.error);
    const mods = appliedModifiers(r.modifiers, { Personenaufzug: 0.3, "Oberkassel, Niederkassel, Carlstadt": 10, Unbekannt: 3 });
    expect(mods.map((m) => m.label)).toEqual(["Personenaufzug", "Oberkassel, Niederkassel, Carlstadt"]);
    const c = comparativeRent(r.fields[0], 80, null, mods);
    // (9,43 + 0,30) × 1,10 = 10,703 → 10,70
    expect(c.perM2).toEqual({ low: 8.35, mid: 10.7, high: 13.06 });
    expect(c.monthly.mid).toBe(856);
  });

  it("Begründung nennt die Zu-/Abschläge", () => {
    const r = parseRentIndexCsv(csv);
    if ("error" in r) throw new Error(r.error);
    const text = rentIndexReason({
      indexName: "Düsseldorf 2026", qualified: false, field: r.fields[0], traits: { buildYear: 1930, area: 80, location: "MITTEL" },
      adjustPct: null, modifiers: [{ label: "Personenaufzug", kind: "EUR_M2", value: 0.3 }, { label: "Rath", kind: "PROZENT", value: -4 }],
      perM2: { low: 1, mid: 2, high: 3 }, newPerM2: 2, fmt: (x) => `${x.toFixed(2).replace(".", ",")} €`,
    });
    expect(text).toContain("einschließlich Zu-/Abschlägen (Personenaufzug +0,30 €/m²; Rath −4 %)");
  });
});
