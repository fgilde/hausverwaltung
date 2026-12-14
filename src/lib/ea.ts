// Einnahmen-Ausgaben-Übersicht (#202) je Objekt und Jahr, nach Zahlungsdatum.
// Einnahmen: Zahlungen auf Sollstellungen des Objekts (Kaution als durchlaufender Posten nicht);
// Erstattungen an Mieter mindern die Einnahmen ihrer Art. Ausgaben: Kostenpositionen; Datum der
// verknüpften Zahlung, sonst Beginn des Leistungszeitraums, sonst 31.12. des Kostenjahres.
// Hat eine Kostenposition Einzelbuchungen (#204), zählt stattdessen jede Buchung mit ihrem Datum.

export const INCOME_KINDS = ["MIETE", "NEBENKOSTEN", "HAUSGELD", "SONSTIGES"] as const;

export type EaPayment = { id: string; date: Date; amount: number; direction: "EINGANG" | "AUSGANG"; chargeType: string; text: string };
export type EaCost = {
  id: string;
  year: number;
  amount: number;
  paymentDate: Date | null;
  serviceStart: Date | null;
  /** Gruppierung: eigenes Konto „acc:<id>“ bzw. Kostenart „type:<TYP>“ */
  account: string;
  accountLabel: string;
  sortKey: string;
  text: string;
  bookings?: { id: string; date: Date; amount: number; text: string | null }[];
};
export type EaRow = { id: string; date: Date; kind: "IN" | "OUT"; group: string; groupLabel: string; text: string; amount: number };
export type EaSum = { group: string; label: string; kind: "IN" | "OUT"; amount: number; count: number };

const cents = (n: number) => Math.round(n * 100) / 100;

/** Buchungsdatum einer Kostenposition. */
export function costDate(c: Pick<EaCost, "paymentDate" | "serviceStart" | "year">): Date {
  return c.paymentDate ?? c.serviceStart ?? new Date(Date.UTC(c.year, 11, 31));
}

export function buildEa(o: { year: number; payments: EaPayment[]; costs: EaCost[]; incomeLabel: (k: string) => string }) {
  const inYear = (d: Date) => d.getUTCFullYear() === o.year;
  const rows: EaRow[] = [];
  for (const p of o.payments) {
    if (!inYear(p.date) || !(INCOME_KINDS as readonly string[]).includes(p.chargeType)) continue;
    rows.push({
      id: p.id, date: p.date, kind: "IN", group: `in:${p.chargeType}`, groupLabel: o.incomeLabel(p.chargeType), text: p.text,
      amount: cents(p.direction === "AUSGANG" ? -p.amount : p.amount),
    });
  }
  const order = new Map<string, string>();
  for (const c of o.costs) {
    const parts = c.bookings?.length
      ? c.bookings.map((b) => ({ id: b.id, date: b.date, text: b.text || c.text, amount: b.amount }))
      : [{ id: c.id, date: costDate(c), text: c.text, amount: c.amount }];
    for (const b of parts) {
      if (!inYear(b.date)) continue;
      order.set(c.account, c.sortKey);
      rows.push({ id: b.id, date: b.date, kind: "OUT", group: c.account, groupLabel: c.accountLabel, text: b.text, amount: cents(b.amount) });
    }
  }
  rows.sort((a, b) => +a.date - +b.date || (a.kind === b.kind ? 0 : a.kind === "IN" ? -1 : 1));

  const sums = new Map<string, EaSum>();
  for (const r of rows) {
    const s = sums.get(r.group) ?? { group: r.group, label: r.groupLabel, kind: r.kind, amount: 0, count: 0 };
    s.amount = cents(s.amount + r.amount);
    s.count++;
    sums.set(r.group, s);
  }
  const incomeOrder = (g: string) => INCOME_KINDS.indexOf(g.slice(3) as (typeof INCOME_KINDS)[number]);
  const income = [...sums.values()].filter((s) => s.kind === "IN").sort((a, b) => incomeOrder(a.group) - incomeOrder(b.group));
  const expenses = [...sums.values()].filter((s) => s.kind === "OUT").sort((a, b) => (order.get(a.group) ?? "").localeCompare(order.get(b.group) ?? ""));
  const incomeTotal = cents(income.reduce((s, x) => s + x.amount, 0));
  const expenseTotal = cents(expenses.reduce((s, x) => s + x.amount, 0));
  return { rows, income, expenses, incomeTotal, expenseTotal, result: cents(incomeTotal - expenseTotal) };
}
