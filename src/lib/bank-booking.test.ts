import { describe, it, expect, vi } from "vitest";
import { newBookings, payerMatches, referenceMatches, takeCharge, type OpenCharge, type Payer } from "./bank-booking";

vi.mock("server-only", () => ({}));

const b = (date: string, amount: number, reference = "Miete") => ({ date, amount, direction: "EINGANG", reference });

describe("newBookings (#92)", () => {
  it("überspringt einen erneut importierten Auszug komplett", () => {
    const file = [b("2026-11-03", 800), b("2026-11-03", 120, "NK")];
    expect(newBookings(file, file)).toEqual([]);
  });

  it("überlappende Auszüge: nur die neuen Tage kommen dazu", () => {
    const existing = [b("2026-11-03", 800)];
    expect(newBookings([b("2026-11-03", 800), b("2026-11-20", 800)], existing)).toEqual([b("2026-11-20", 800)]);
  });

  it("zwei gleiche Buchungen im Auszug, eine schon da: die zweite kommt dazu", () => {
    const e = b("2026-11-03", 50, "Spende");
    expect(newBookings([e, e], [e])).toEqual([e]);
  });
});

const mueller: Payer = { firstName: "Hans", lastName: "Müller", iban: "DE02 1203 0000 0000 2020 51", accountHolder: null };
const meier: Payer = { firstName: "Eva", lastName: "Meier", iban: null, accountHolder: "Eva und Tom Meier" };

describe("payerMatches", () => {
  it("IBAN gleich, Schreibweise egal", () => expect(payerMatches(mueller, null, "DE02120300000000202051")).toBe(true));
  it("Nachname mit Umlaut-Umschrift", () => expect(payerMatches(mueller, "MUELLER, HANS", null)).toBe(true));
  it("Kontoinhaber", () => expect(payerMatches(meier, "Tom Meier und Eva", null)).toBe(true));
  it("fremder Zahler", () => expect(payerMatches(mueller, "Stadtwerke", "DE89370400440532013000")).toBe(false));
  it("ohne Gegenseite keine Zuordnung", () => expect(payerMatches(mueller, undefined, undefined)).toBe(false));
});

describe("takeCharge", () => {
  const open = (): OpenCharge[] => [
    { id: "meier-nov", open: 800, payers: [meier] },
    { id: "mueller-nov", open: 800, payers: [mueller] },
  ];

  it("gleicher Betrag bei zwei Mietern: nimmt den passenden Zahler", () => {
    expect(takeCharge(open(), { amount: 800, direction: "EINGANG", counterparty: "Hans Müller" })).toBe("mueller-nov");
  });

  it("nur Betrag passt, Zahler unbekannt: bleibt unzugeordnet", () => {
    expect(takeCharge(open(), { amount: 800, direction: "EINGANG", counterparty: "Umbuchung Rücklage" })).toBeNull();
  });

  it("verbraucht die Sollstellung und ignoriert Ausgänge", () => {
    const o = open();
    expect(takeCharge(o, { amount: 800, direction: "EINGANG", counterparty: "Meier" })).toBe("meier-nov");
    expect(takeCharge(o, { amount: 800, direction: "EINGANG", counterparty: "Meier" })).toBeNull();
    expect(takeCharge(open(), { amount: 800, direction: "AUSGANG", counterparty: "Meier" })).toBeNull();
  });
});

describe("Zahlungskennung", () => {
  const withRef = (): OpenCharge[] => [
    { id: "alt-ohne", open: 800, payers: [meier] },
    { id: "mueller-dez", open: 800, payers: [mueller], paymentReference: "1203" },
    { id: "mueller-nov", open: 800, payers: [mueller], paymentReference: "1203" },
  ];
  const e = (reference: string | null, extra: object = {}) => ({ amount: 800, direction: "EINGANG", reference, ...extra });

  it("ganzes Token trifft, Teilzahl nicht", () => {
    expect(referenceMatches("1203", "Miete 1203 November")).toBe(true);
    expect(referenceMatches("1203", "Miete 112034")).toBe(false);
    expect(referenceMatches("1203", "Miete 12034")).toBe(false);
    expect(referenceMatches("1203", "Miete 51203")).toBe(false);
  });

  it("führende Nullen zählen nicht", () => {
    for (const t of ["VS 0001203", "VS0001203", "0001203"]) expect(referenceMatches("1203", t)).toBe(true);
    expect(referenceMatches("0001203", "VS 1203")).toBe(true);
    expect(referenceMatches("1203", "VS 10203")).toBe(false);
  });

  it("VS-Formen und Groß-/Kleinschreibung", () => {
    for (const t of ["VS:1203", "VS 1203", "/VS/1203", "vs.1203,", "VS1203"]) expect(referenceMatches("1203", t)).toBe(true);
    expect(referenceMatches("ab-12", "Miete /ab 12/")).toBe(true);
    expect(referenceMatches("", "Miete")).toBe(false);
    expect(referenceMatches(null, "Miete")).toBe(false);
  });

  it("Kennung gewinnt trotz fremdem Zahler", () => {
    expect(takeCharge(withRef(), e("VS:1203", { counterparty: "Partnerin Schmidt" }))).toBe("mueller-dez");
  });

  it("älteste Fälligkeit zuerst (Reihenfolge der Liste)", () => {
    const o = withRef();
    expect(takeCharge(o, e("VS 1203"))).toBe("mueller-dez");
    expect(takeCharge(o, e("VS 1203"))).toBe("mueller-nov");
    expect(takeCharge(o, e("VS 1203"))).toBeNull();
  });

  it("ohne Treffer bleibt die Zahlerzuordnung", () => {
    expect(takeCharge(withRef(), e("Miete", { counterparty: "Eva Meier" }))).toBe("alt-ohne");
    const noRef: OpenCharge[] = [{ id: "m", open: 800, payers: [mueller] }];
    expect(takeCharge(noRef, e("VS 1203", { counterparty: "Hans Müller" }))).toBe("m");
  });

  it("Betrag muss exakt passen", () => {
    expect(takeCharge(withRef(), e("VS:1203", { amount: 799.99, counterparty: "Hans Müller" }))).toBeNull();
  });

  it("Teilzahl der Kennung reicht nicht", () => {
    expect(takeCharge(withRef(), e("VS 112034"))).toBeNull();
  });
});
