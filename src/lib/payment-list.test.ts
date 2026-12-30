import { describe, expect, it } from "vitest";
import { paymentList } from "./payment-list";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const c = (type: string, month: string, amount: number, payments: [string, number][] = []) => ({
  type, period: d(`${month}-01`), dueDate: d(`${month}-03`), amount, description: null, payments: payments.map(([day, a]) => ({ date: d(day), amount: a })),
});

describe("paymentList", () => {
  const charges = [
    c("NEBENKOSTEN", "2026-01", 100, [["2026-01-09", 40], ["2026-01-02", 40]]),
    c("MIETE", "2026-01", 500, [["2026-01-02", 500]]),
    c("MIETE", "2025-12", 500),
    c("MIETE", "2026-05", 500),
    c("MIETE", "2026-06", 500, [["2026-01-20", 500]]),
  ];
  it("listet Posten mit Zahlungen, Künftiges nur wenn bezahlt", () => {
    const r = paymentList(charges, d("2026-02-01"));
    expect(r.rows.map((x) => [x.type, x.period.toISOString().slice(0, 7), x.open])).toEqual([["MIETE", "2025-12", 500], ["MIETE", "2026-01", 0], ["NEBENKOSTEN", "2026-01", 20], ["MIETE", "2026-06", 0]]);
    expect(r.rows[2].payments.map((p) => p.date)).toEqual([d("2026-01-02"), d("2026-01-09")]);
    expect(r).toMatchObject({ due: 1600, paid: 1080, open: 520 });
  });
  it("nennt den Zahler laut Bank, auch wenn er wechselt", () => {
    const pay = (day: string, counterparty: string | null) => ({ date: d(day), amount: 250, counterparty });
    const r = paymentList([{ ...c("MIETE", "2026-01", 500), payments: [pay("2026-01-20", " Max Beispiel "), pay("2026-01-02", "Erika Beispiel")] }, { ...c("MIETE", "2026-02", 250), payments: [pay("2026-02-02", null)] }], d("2026-03-01"));
    expect(r.rows.map((x) => x.payments.map((p) => p.payer))).toEqual([["Erika Beispiel", "Max Beispiel"], [null]]);
  });
  it("beschränkt auf ein Jahr", () => expect(paymentList(charges, d("2026-02-01"), 2025)).toMatchObject({ due: 500, paid: 0, open: 500 }));
});
