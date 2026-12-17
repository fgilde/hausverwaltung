import { describe, expect, it } from "vitest";
import { accountChoice, accountDefaults, accountLabel, accountOptions, noteAccountNumber, noteMatches, parseAccountChoice, parseAccountsCsv } from "./cost-account";

const label = (t: string) => ({ BELEUCHTUNG: "Beleuchtung", VERWALTUNG: "Verwaltung", SONSTIGE: "Sonstige" })[t] ?? t;

describe("Kontenplan (#202)", () => {
  it("Auswahlwert: eigenes Konto oder Standardkonto der Kostenart", () => {
    expect(accountChoice({ accountId: "a1", type: "BELEUCHTUNG" })).toBe("acc:a1");
    expect(accountChoice({ accountId: null, type: "BELEUCHTUNG" })).toBe("type:BELEUCHTUNG");
    expect(parseAccountChoice("acc:a1")).toEqual({ accountId: "a1" });
    expect(parseAccountChoice("type:VERWALTUNG")).toEqual({ type: "VERWALTUNG" });
    expect(parseAccountChoice("type:GIBTSNICHT")).toBeNull();
    expect(parseAccountChoice("")).toBeNull();
  });

  it("Optionen: eigene Konten nach Nummer, inaktive nur wenn gewählt, danach Kostenarten", () => {
    const accs = [
      { id: "b", number: 4301, name: "Steuerberater", costType: "VERWALTUNG", active: true },
      { id: "a", number: 4080, name: "Allgemeinstrom", costType: "BELEUCHTUNG", active: true },
      { id: "c", number: 4303, name: "Inserate", costType: "SONSTIGE", active: false },
    ];
    const opts = accountOptions(accs, label);
    expect(opts.slice(0, 2).map((o) => o.label)).toEqual(["4080 Allgemeinstrom (Beleuchtung)", "4301 Steuerberater (Verwaltung)"]);
    expect(opts.some((o) => o.value === "acc:c")).toBe(false);
    expect(accountOptions(accs, label, "c").some((o) => o.value === "acc:c")).toBe(true);
    expect(opts.at(-1)).toEqual({ value: "type:SONSTIGE", label: "Sonstige" });
    expect(accountLabel({ number: null, name: "Bank" })).toBe("Bank");
  });

  it("CSV: Kostenart als Schlüssel oder Bezeichnung", () => {
    const r = parseAccountsCsv("nummer;bezeichnung;kostenart\n4080;Allgemeinstrom;Beleuchtung\n4301;Steuerberater;VERWALTUNG\n;Bankgebühren;sonstige\n", label);
    expect(r).toEqual({ accounts: [
      { number: 4080, name: "Allgemeinstrom", costType: "BELEUCHTUNG" },
      { number: 4301, name: "Steuerberater", costType: "VERWALTUNG" },
      { number: null, name: "Bankgebühren", costType: "SONSTIGE" },
    ] });
  });

  it("CSV: Fehler mit Zeilennummer", () => {
    expect(parseAccountsCsv("nummer;name\n", label)).toEqual({ error: "Spalten fehlen: bezeichnung, kostenart" });
    expect(parseAccountsCsv("nummer;bezeichnung;kostenart\n4080;Strom;Elektrik", label)).toEqual({ error: "Zeile 2: unbekannte Kostenart „Elektrik“" });
    expect(parseAccountsCsv("nummer;bezeichnung;kostenart\n4080;A;Sonstige\n4080;B;Sonstige", label)).toEqual({ error: "Zeile 3: Nummer 4080 doppelt" });
    expect(parseAccountsCsv("nummer;bezeichnung;kostenart\n40,5;A;Sonstige", label)).toEqual({ error: "Zeile 2: Nummer muss eine ganze Zahl sein" });
  });

  it("Kontonummer aus Import-Notiz (#203)", () => {
    expect(noteAccountNumber("Konto 4080 Allgemeinstrom; 13 Buchung(en) aus Altprogramm")).toBe(4080);
    expect(noteAccountNumber("Konto 4080; x")).toBeNull();
    expect(noteAccountNumber("Abschlag Konto 4080 ")).toBeNull();
    expect(noteAccountNumber(null)).toBeNull();
  });

  it("Vorschau: passende Kostenart zuordnen, abweichende getrennt zeigen (#203)", () => {
    const costs = [
      { id: "a", note: "Konto 4080 Allgemeinstrom; 13 Buchung(en)", type: "BELEUCHTUNG", amount: 120.5 },
      { id: "b", note: "Konto 4080 Allgemeinstrom; 2 Buchung(en)", type: "BELEUCHTUNG", amount: 10.25 },
      { id: "c", note: "Konto 4080 Allgemeinstrom; 1 Buchung(en)", type: "SONSTIGE", amount: 5 },
      { id: "d", note: "Konto 40800 x", type: "BELEUCHTUNG", amount: 99 },
      { id: "e", note: null, type: "BELEUCHTUNG", amount: 1 },
    ];
    expect(noteMatches({ number: 4080, costType: "BELEUCHTUNG" }, costs)).toEqual({ match: ["a", "b"], matchSum: 130.75, conflict: ["c"], conflictSum: 5 });
    expect(noteMatches({ number: null, costType: "BELEUCHTUNG" }, costs)).toEqual({ match: [], matchSum: 0, conflict: [], conflictSum: 0 });
  });

  it("CSV mit Vorgaben umlagefaehig/schluessel (#206)", () => {
    const ml = (m: string) => ({ AREA: "Wohnfläche", UNITS: "Anzahl Einheiten", PERSONS: "Personenzahl", CONSUMPTION: "Verbrauch", MEA: "Miteigentumsanteile" })[m] ?? m;
    const csv = [
      "nummer;bezeichnung;kostenart;umlagefaehig;schluessel",
      "4080;Allgemeinstrom;Beleuchtung;ja;Fläche",
      "4301;Steuerberater;Verwaltung;nein;",
      "4030;Müll;Sonstige;;Personenzahl",
      "4150;Wasser;Sonstige;x;CONSUMPTION",
    ].join("\n");
    const r = parseAccountsCsv(csv, label, ml);
    expect(r).toEqual({ accounts: [
      { number: 4080, name: "Allgemeinstrom", costType: "BELEUCHTUNG", umlagefaehig: true, method: "AREA" },
      { number: 4301, name: "Steuerberater", costType: "VERWALTUNG", umlagefaehig: false, method: null },
      { number: 4030, name: "Müll", costType: "SONSTIGE", umlagefaehig: null, method: "PERSONS" },
      { number: 4150, name: "Wasser", costType: "SONSTIGE", umlagefaehig: true, method: "CONSUMPTION" },
    ] });
    expect(parseAccountsCsv("nummer;bezeichnung;kostenart;schluessel\n1;A;Sonstige;Festanteil", label, ml)).toEqual({ error: "Zeile 2: unbekannter Schlüssel „Festanteil“" });
    expect(parseAccountsCsv("nummer;bezeichnung;kostenart;umlagefaehig\n1;A;Sonstige;vielleicht", label, ml)).toEqual({ error: "Zeile 2: umlagefaehig „vielleicht“ (ja/nein erwartet)" });
  });

  it("Vorgaben je Auswahlwert, nur Konten mit Vorgabe (#206)", () => {
    expect(accountDefaults([
      { id: "a", method: "AREA", umlagefaehig: true },
      { id: "b", method: null, umlagefaehig: false },
      { id: "c", method: null, umlagefaehig: null },
    ])).toEqual({ "acc:a": { method: "AREA", umlagefaehig: "true" }, "acc:b": { method: null, umlagefaehig: "false" } });
  });
});

