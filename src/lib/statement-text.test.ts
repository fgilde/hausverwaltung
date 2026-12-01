import { describe, it, expect } from "vitest";
import { statementPaymentText as raw } from "./statement-text";

// Intl setzt vor € ein geschütztes Leerzeichen
const statementPaymentText = (s: Parameters<typeof raw>[0]) => raw(s).replace(/\u00a0/g, " ");

const base = { date: new Date("2026-03-01T00:00:00Z"), allocated: 1200, iban: "DE89 3704 0044 0532 0130 00", holder: "Muster Verwaltung", purpose: "BK 2025 Whg 3" };

describe("Zahlungstext der Einzelabrechnung (#122)", () => {
  it("Nachzahlung mit Frist (30 Tage), Bankverbindung und Verwendungszweck", () => {
    expect(statementPaymentText({ ...base, balance: -123.4 })).toBe(
      "Bitte überweisen Sie die Nachzahlung von 123,40 € bis zum 31.03.2026 auf das Konto DE89 3704 0044 0532 0130 00 (Muster Verwaltung), Verwendungszweck: BK 2025 Whg 3.",
    );
  });
  it("ohne Konto kein leerer Kontosatz", () => {
    expect(statementPaymentText({ ...base, iban: null, balance: -10 })).toBe(
      "Bitte überweisen Sie die Nachzahlung von 10,00 € bis zum 31.03.2026, Verwendungszweck: BK 2025 Whg 3.",
    );
  });
  it("Guthaben mit Standardtext, eigener Text mit Platzhaltern", () => {
    expect(statementPaymentText({ ...base, balance: 50 })).toContain("Das Guthaben von 50,00 € überweisen wir Ihnen bis zum 31.03.2026");
    expect(statementPaymentText({ ...base, balance: 50, textCredit: "Gutschrift {{saldo}}, neue Vorauszahlung {{neue_vorauszahlung}}" })).toBe(
      "Gutschrift 50,00 €, neue Vorauszahlung 100,00 €",
    );
  });
  it("ausgeglichen: kein Text", () => {
    expect(statementPaymentText({ ...base, balance: 0 })).toBe("");
  });
});
