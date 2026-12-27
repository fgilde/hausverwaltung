import { describe, it, expect } from "vitest";
import { statementRows, s35aRows } from "./statement-rows";
import type { StatementItem } from "@/lib/allocation/statement";

const item = (o: Partial<StatementItem>): StatementItem => ({
  costId: "c", part: "full", method: "AREA", total: 1800, totalBasis: 211, unitBasis: 62.5, leaseFactor: 1, apportion: "months", amount: 533.18, ...o,
});

describe("Zeilen der Einzelabrechnung (#94)", () => {
  const costs = [{ id: "c", type: "GRUNDSTEUER", note: null }, { id: "h", type: "HEIZUNG", note: "Gas" }];
  const label = (k: string) => ({ GRUNDSTEUER: "Grundsteuer", HEIZUNG: "Heizung" })[k] ?? k;

  it("Fläche mit Basis und Monatsanteil", () => {
    expect(statementRows([item({})], costs, label, "12/12")[0]).toEqual({
      label: "Grundsteuer", total: 1800, key: "Wohnfläche", basis: "62,50 von 211,00 m²", share: "", amount: 533.18,
    });
    expect(statementRows([item({ leaseFactor: 7 / 12 })], costs, label, "7/12")[0].share).toBe("7/12");
  });
  it("Kontoverweis aus einem Import erscheint nicht, andere Notizen schon", () => {
    const c = (note: string) => [{ id: "c", type: "GRUNDSTEUER", note }];
    expect(statementRows([item({})], c("Konto 4010 Grundsteuer; 6 Buchung(en) aus Altprogramm"), label, "12/12")[0].label).toBe("Grundsteuer");
    expect(statementRows([item({})], c("Vorderhaus"), label, "12/12")[0].label).toBe("Grundsteuer (Vorderhaus)");
  });
  it("Heizkosten getrennt, Notiz im Namen, Verbrauchsanteil in %", () => {
    const r = statementRows([item({ costId: "h", part: "consumption", method: "CONSUMPTION", apportion: "consumption", leaseFactor: 0.5, unitBasis: 930, totalBasis: 2280 })], costs, label, "6/12")[0];
    expect(r.label).toBe("Heizung (Gas) – Verbrauchskosten");
    expect(r.basis).toBe("930,00 von 2.280,00");
    expect(r.share).toBe("50 %");
  });
  it("Personen mit Zeitscheiben: Personenjahre, kein eigener Zeitanteil", () => {
    const r = statementRows([item({ method: "PERSONS", apportion: "persons", unitBasis: 1.4959, totalBasis: 5.5 })], costs, label, "12/12")[0];
    expect(r.basis).toBe("17,95 von 66,00 Personenmonaten");
    expect(r.share).toBe("");
  });
  it("externe Abrechnung (#120): Anbieter und Datum im Namen, Betrag von Gesamtbetrag", () => {
    const ext = [{ id: "i", type: "HEIZUNG", note: null, externalProvider: "ista", externalDate: new Date("2026-03-12T00:00:00Z") }];
    const r = statementRows([item({ costId: "i", method: "CUSTOM", unitBasis: 1068.24, totalBasis: 6475.88 })], ext, label, "12/12")[0];
    expect(r.label).toBe("Heizung lt. Abrechnung ista vom 12.03.2026");
    expect(r.key).toBe("Einzelabrechnung");
    expect(r.basis).toBe("1.068,24 von 6.475,88");
  });
  it("Leistungszeitraum: Gesamtbetrag in der Buchungswährung, im PDF als ISO-Code", () => {
    const part = [{ id: "c", type: "GRUNDSTEUER", note: null, fullAmount: 1200, serviceShare: { days: 73, totalDays: 365, text: "01.01.–14.03." } }];
    expect(statementRows([item({})], part, label, "12/12")[0].label).toBe("Grundsteuer, anteilig 01.01.–14.03. (73/365 Tage von 1.200,00 €)");
    expect(statementRows([item({})], part, label, "12/12", undefined, "UAH")[0].label).toBe("Grundsteuer, anteilig 01.01.–14.03. (73/365 Tage von 1.200,00 UAH)");
  });
  it("Fallback auf Fläche wird gekennzeichnet (#126)", () => {
    const r = statementRows([item({ costId: "h", fallback: true })], costs, label, "12/12")[0];
    expect(r.key).toBe("Wohnfläche (keine Verbrauchswerte)");
  });

  it("Mietminderung mindert den Anteil, Gutschrift begrenzt die Arbeitskosten", () => {
    const c = [{ ...costs[0], amount: 200, s35aKind: "HANDWERKER" as const, s35aAmount: 500 }];
    const [r] = s35aRows([item({ costId: c[0].id, amount: 100 })], c, label, "EUR", 0.2);
    expect([r.total, r.share]).toEqual([200, 80]);
  });
});
