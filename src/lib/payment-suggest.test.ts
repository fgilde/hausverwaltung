import { describe, expect, it, vi } from "vitest";
import { allocateRent } from "./rent-allocate";
import { paymentState, suggestLease, suggestPast, unitInText, type SuggestLease } from "./payment-suggest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const pay = (o: object = {}) => ({ date: d("2026-10-05"), amount: 700, direction: "EINGANG", reference: "Miete und Nebenkosten Muster strasse 7 3. OG links", counterparty: null, counterpartyIban: null, ...o });
const lease = (id: string, unitLabel: string, o: Partial<SuggestLease> = {}): SuggestLease => ({
  id, unitLabel, paymentReference: null, startDate: d("2020-01-01"), endDate: null, payers: [{ firstName: "A", lastName: `Mieter${id}`, iban: null, accountHolder: null }], ...o,
});

describe("suggestLease", () => {
  it("Einheit im Verwendungszweck, trotz Umbruch und ähnlicher Bezeichnungen", () => {
    const ls = [lease("1", "3. OG links"), lease("2", "3. OG rechts"), lease("3", "OG links")];
    expect(suggestLease(pay(), ls, new Map())).toEqual({ leaseId: "1", why: "unit" });
    expect(unitInText("3. OG links", "13. OG links")).toBe(false);
  });
  it("IBAN vor Einheit, laufender Vertrag vor beendetem", () => {
    const payers = [{ firstName: "B", lastName: "Test", iban: "DE00 1234", accountHolder: null }];
    const ls = [lease("1", "3. OG links"), lease("2", "EG", { payers, endDate: d("2022-01-01") }), lease("4", "1. OG", { payers })];
    expect(suggestLease(pay({ counterpartyIban: "DE001234" }), ls, new Map())).toEqual({ leaseId: "4", why: "iban" });
  });
  it("gelernte IBAN; mehrdeutig wird nicht geraten", () => {
    const ls = [lease("1", "EG"), lease("2", "OG")];
    expect(suggestLease(pay({ reference: "x", counterpartyIban: "DE1" }), ls, new Map([["DE1", "2"]]))).toEqual({ leaseId: "2", why: "learned" });
    const same = [lease("1", "EG", { payers: [{ firstName: "", lastName: "Meier", iban: null, accountHolder: null }] }), lease("2", "OG", { payers: [{ firstName: "", lastName: "Meier", iban: null, accountHolder: null }] })];
    expect(suggestLease(pay({ reference: "x", counterparty: "Meier" }), same, new Map())).toBeNull();
  });
});

describe("allocateRent", () => {
  const rows = [
    { id: "a", month: "2026-08", type: "NEBENKOSTEN", open: 10 },
    { id: "b", month: "2026-09", type: "NEBENKOSTEN", open: 10 },
    { id: "m", month: "2026-10", type: "MIETE", open: 600 },
    { id: "n", month: "2026-10", type: "NEBENKOSTEN", open: 120 },
    { id: "z", month: "2026-11", type: "MIETE", open: 600 },
    { id: "y", month: "2026-11", type: "NEBENKOSTEN", open: 120 },
  ];
  it("genau ein Monat", () => expect(allocateRent(720, "2026-10-05", rows)).toEqual({ m: 600, n: 120 }));
  it("fast der ganze Monat: keine alten Kleinstbeträge", () => expect(allocateRent(710, "2026-10-05", rows)).toEqual({ m: 600, n: 110 }));
  it("Monatsende bei bezahltem Monat: Folgemonat", () => expect(allocateRent(710, "2026-10-30", rows.filter((r) => r.month !== "2026-10"))).toEqual({ z: 600, y: 110 }));
  it("Teilbetrag: Rückstände zuerst, Miete vor NK", () => expect(allocateRent(300, "2026-10-05", rows)).toEqual({ a: 10, b: 10, m: 280 }));
  it("Knopf Rückstände zuerst", () => expect(allocateRent(710, "2026-10-05", rows, "arrears")).toEqual({ a: 10, b: 10, m: 600, n: 90 }));
  it("genau ein alter Monat", () => expect(allocateRent(10, "2026-10-05", rows)).toEqual({ a: 10 }));
  it("Überzahlung auf NK des Monats, spätere Monate bleiben", () => expect(allocateRent(800, "2026-10-05", rows)).toEqual({ a: 10, b: 10, m: 600, n: 180 }));
});

describe("suggestPast", () => {
  const past = (o: object) => ({ ...pay({ direction: "AUSGANG", amount: 166, counterpartyIban: "DE5" }), target: "", ...o });
  it("Vertragsnummer schlägt neuere Buchung derselben IBAN", () => {
    const hit = suggestPast(pay({ direction: "AUSGANG", amount: 180, counterpartyIban: "DE5", reference: "VK:1234567890/ Abschlag" }), [
      past({ target: "Wasser", reference: "VK:1234567890/ alt", date: d("2026-01-01") }),
      past({ target: "Strom", reference: "VK:9876543210/ neu", date: d("2026-09-01") }),
    ]);
    expect(hit?.target).toBe("Wasser");
  });
  it("gleicher Text ohne IBAN, andere IBAN nicht", () => {
    const p = pay({ direction: "AUSGANG", reference: "Rente", counterpartyIban: null });
    expect(suggestPast(p, [past({ target: "R", reference: "Rente", counterpartyIban: null })])?.target).toBe("R");
    expect(suggestPast({ ...p, counterpartyIban: "DE9" }, [past({ target: "R", reference: "Rente" })])).toBeNull();
  });
});

it("paymentState", () => {
  const now = d("2026-10-05");
  const p = { reviewedAt: null, skippedAt: null, autoAssigned: false, expectedAmount: null, createdAt: now };
  expect(paymentState(p)).toBe("open");
  expect(paymentState({ ...p, skippedAt: now })).toBe("skipped");
  expect(paymentState({ ...p, autoAssigned: true })).toBe("auto");
  expect(paymentState({ ...p, autoAssigned: true, expectedAmount: 5 })).toBe("deviation");
  expect(paymentState({ ...p, reviewedAt: now })).toBe("legacy");
  expect(paymentState({ ...p, reviewedAt: d("2026-10-06") })).toBe("manual");
  expect(paymentState({ ...p, reviewedAt: d("2026-10-06"), autoAssigned: true })).toBe("autoDone");
});
