import { describe, it, expect, vi } from "vitest";
import { allocatePartial, chargeGroup, foldText, matchBooking, newBookings, PARTIAL_NOTE, payerMatches, referenceMatches, takeCharge, takeCharges, type OpenCharge, type Payer } from "./bank-booking";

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

describe("Dubletten trotz anderer Schreibweise (#136)", () => {
  const umlaut = b("2026-12-01", 800, "Miete 12/2026 Musterstraße 1, Mösingen");
  it.each([
    "Miete 12/2026 Musterstrasse 1, Mosingen",
    "Miete 12/2026 Musterstrasse 1, Moesingen",
    "MIETE 12/2026  Musterstraße 1,\nMösingen",
  ])("gleiche Buchung als %j wird übersprungen", (text) => {
    expect(newBookings([b("2026-12-01", 800, text)], [umlaut])).toEqual([]);
  });

  it("anderer Text bleibt eine neue Buchung", () => {
    expect(newBookings([b("2026-12-01", 800, "Miete 12/2026 Hauptstr. 2")], [umlaut])).toHaveLength(1);
  });

  it("foldText: Umlaute, ß, Groß-/Kleinschreibung, Leerraum und Satzzeichen", () => {
    expect(foldText("Straße  Ä,Ö-Ü\n1")).toBe(foldText("strasse aoue 1"));
    expect(foldText("Mösingen")).toBe(foldText("Moesingen"));
  });
});

describe("Bankreferenz (#136)", () => {
  const r = (ref: string) => ({ ...b("2026-12-01", 50, "Spende"), ref });
  it("gleiche Referenz: übersprungen", () => {
    expect(newBookings([r("A1")], [r("A1")])).toEqual([]);
  });
  it("zwei gleiche Buchungen aus zwei Auszügen mit verschiedenen Referenzen: beide gebucht", () => {
    expect(newBookings([r("A2")], [r("A1")])).toEqual([r("A2")]);
  });
  it("vorhandene Buchung ohne Referenz (anderer Weg) gilt weiter als Dublette", () => {
    expect(newBookings([r("A1")], [b("2026-12-01", 50, "Spende")])).toEqual([]);
  });
  it("zwei gleiche im Auszug, eine ohne Referenz schon da: die zweite kommt dazu", () => {
    expect(newBookings([r("A1"), r("A2")], [b("2026-12-01", 50, "Spende")])).toEqual([r("A2")]);
  });
});

describe("takeCharges: Sammelzahlung Kaltmiete + NK (#106)", () => {
  const split = (): OpenCharge[] => [
    { id: "m-nov-kalt", open: 650, payers: [mueller], paymentReference: "1203", group: "L1:2026-11" },
    { id: "m-nov-nk", open: 150, payers: [mueller], paymentReference: "1203", group: "L1:2026-11" },
    { id: "m-dez-kalt", open: 650, payers: [mueller], paymentReference: "1203", group: "L1:2026-12" },
    { id: "m-dez-nk", open: 150, payers: [mueller], paymentReference: "1203", group: "L1:2026-12" },
    { id: "x-nov-kalt", open: 650, payers: [meier], group: "L2:2026-11" },
    { id: "x-nov-nk", open: 150, payers: [meier], group: "L2:2026-11" },
  ];
  const e = (amount: number, x: Partial<{ reference: string; counterparty: string }> = {}) => ({ amount, direction: "EINGANG", ...x });

  it("Summe passt per Zahlungskennung: ältester Monat, beide Posten, werden verbraucht", () => {
    const o = split();
    expect(takeCharges(o, e(800, { reference: "VS 1203" }))).toEqual([{ id: "m-nov-kalt", amount: 650 }, { id: "m-nov-nk", amount: 150 }]);
    expect(takeCharges(o, e(800, { reference: "VS 1203" }))).toEqual([{ id: "m-dez-kalt", amount: 650 }, { id: "m-dez-nk", amount: 150 }]);
    expect(takeCharges(o, e(800, { reference: "VS 1203" }))).toBeNull();
  });

  it("Summe passt per Zahler, nicht über Verträge hinweg", () => {
    expect(takeCharges(split(), e(800, { counterparty: "Tom Meier" }))).toEqual([{ id: "x-nov-kalt", amount: 650 }, { id: "x-nov-nk", amount: 150 }]);
    expect(takeCharges(split(), e(800, { counterparty: "Stadtwerke" }))).toBeNull();
  });

  it("einzelne Sollstellung mit genau dem Betrag hat Vorrang", () => {
    expect(takeCharges(split(), e(150, { reference: "VS 1203" }))).toEqual([{ id: "m-nov-nk", amount: 150 }]);
  });

  it("Betrag passt zu keiner Gruppe: bleibt unzugeordnet; Monate werden nicht gemischt", () => {
    expect(takeCharges(split(), e(799.99, { reference: "VS 1203" }))).toBeNull();
    expect(takeCharges(split(), e(1600, { reference: "VS 1203" }))).toBeNull();
    expect(takeCharges(split(), { amount: 800, direction: "AUSGANG", reference: "VS 1203" })).toBeNull();
  });

  it("ohne Gruppe (z. B. ohne Vertrag) keine Sammelzuordnung", () => {
    const o = split().map((c) => ({ ...c, group: null }));
    expect(takeCharges(o, e(800, { reference: "VS 1203" }))).toBeNull();
  });
});

describe("chargeGroup (#167)", () => {
  it("Vertrag + Monat, ohne Vertrag keine Gruppe", () => {
    expect(chargeGroup("L1", new Date("2026-11-01T00:00:00Z"))).toBe("L1:2026-11");
    expect(chargeGroup(null, new Date("2026-11-01T00:00:00Z"))).toBeNull();
  });
});

describe("allocatePartial: Teil- und Überzahlungen (Issue 02)", () => {
  const rules = { nkFirst: false, arrearsFirst: true, overpayToNk: true };
  const e = (amount: number, x: Partial<Parameters<typeof allocatePartial>[1]> = {}) => ({ amount, direction: "EINGANG", reference: "VS 1203", date: "2026-11-05", ...x });
  const lease = (): OpenCharge[] => [
    { id: "nov-kalt", open: 900, payers: [mueller], paymentReference: "1203", group: "L1:2026-11", type: "MIETE" },
    { id: "nov-nk", open: 150, payers: [mueller], paymentReference: "1203", group: "L1:2026-11", type: "NEBENKOSTEN" },
    { id: "dez-kalt", open: 900, payers: [mueller], paymentReference: "1203", group: "L1:2026-12", type: "MIETE" },
    { id: "dez-nk", open: 150, payers: [mueller], paymentReference: "1203", group: "L1:2026-12", type: "NEBENKOSTEN" },
  ];

  it("Teilzahlung: erst Kaltmiete, Rest auf NK", () => {
    expect(allocatePartial(lease(), e(1000), rules)).toEqual([{ id: "nov-kalt", amount: 900 }, { id: "nov-nk", amount: 100 }]);
  });
  it("Reihenfolge NK zuerst", () => {
    expect(allocatePartial(lease(), e(1000), { ...rules, nkFirst: true })).toEqual([{ id: "nov-nk", amount: 150 }, { id: "nov-kalt", amount: 850 }]);
  });
  it("Überzahlung auf die NK des Monats, Folgemonat bleibt unberührt", () => {
    expect(allocatePartial(lease(), e(1210), rules)).toEqual([{ id: "nov-kalt", amount: 900 }, { id: "nov-nk", amount: 310 }]);
  });
  it("Überzahlung unzugeordnet, wenn so eingestellt", () => {
    expect(allocatePartial(lease(), e(1210), { ...rules, overpayToNk: false })).toEqual([{ id: "nov-kalt", amount: 900 }, { id: "nov-nk", amount: 150 }, { id: null, amount: 160 }]);
  });
  it("Rückstände zuerst (ältester Monat), dann der Zahlungsmonat", () => {
    const o = lease();
    expect(allocatePartial(o, e(1500, { date: "2026-12-04" }), rules)).toEqual([
      { id: "nov-kalt", amount: 900 }, { id: "nov-nk", amount: 150 }, { id: "dez-kalt", amount: 450 },
    ]);
    expect(o.find((x) => x.id === "dez-kalt")!.open).toBe(450);
  });
  it("ohne Rückstände-zuerst nur der Zahlungsmonat", () => {
    expect(allocatePartial(lease(), e(1000, { date: "2026-12-04" }), { ...rules, arrearsFirst: false })).toEqual([{ id: "dez-kalt", amount: 900 }, { id: "dez-nk", amount: 100 }]);
  });
  it("Zahlung vor dem ersten offenen Monat geht in den ältesten Monat", () => {
    expect(allocatePartial(lease(), e(500, { date: "2026-10-28" }), rules)).toEqual([{ id: "nov-kalt", amount: 500 }]);
  });
  it("Zahler passt zu zwei Verträgen: keine Zuordnung", () => {
    const o = [...lease(), { id: "x", open: 500, payers: [mueller], paymentReference: "1203", group: "L2:2026-11", type: "MIETE" }];
    expect(allocatePartial(o, e(1000), rules)).toBeNull();
  });
  it("unbekannter Zahler, Ausgang und Kaution werden nicht verteilt", () => {
    expect(allocatePartial(lease(), e(1000, { reference: "Stadtwerke" }), rules)).toBeNull();
    expect(allocatePartial(lease(), e(1000, { direction: "AUSGANG" }), rules)).toBeNull();
    const k: OpenCharge[] = [{ id: "k", open: 1000, payers: [mueller], paymentReference: "1203", group: "L1:2026-11", type: "KAUTION" }];
    expect(allocatePartial(k, e(500), rules)).toBeNull();
  });
});

describe("matchBooking", () => {
  const o = (): OpenCharge[] => [{ id: "a", open: 800, payers: [mueller], paymentReference: "1203", group: "L1:2026-11", type: "MIETE" }];
  it("genauer Betrag ohne Hinweis, Teilzahlung mit Hinweis, ausgeschaltet keine", () => {
    const rules = { nkFirst: false, arrearsFirst: true, overpayToNk: true };
    expect(matchBooking(o(), { amount: 800, direction: "EINGANG", reference: "1203" }, rules)).toEqual({ hits: [{ id: "a", amount: 800 }] });
    expect(matchBooking(o(), { amount: 700, direction: "EINGANG", reference: "1203", date: "2026-11-03" }, rules)).toEqual({ hits: [{ id: "a", amount: 700 }], note: PARTIAL_NOTE });
    expect(matchBooking(o(), { amount: 700, direction: "EINGANG", reference: "1203" }, null)).toEqual({ hits: null });
  });
});
