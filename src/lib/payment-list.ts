type Charge = { type: string; period: Date; dueDate: Date; amount: unknown; description: string | null; payments: { date: Date; amount: unknown; counterparty?: string | null }[] };

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Zahlungsliste (#382): je Sollstellung die zugeordneten Zahlungen mit Zahler laut Bank, älteste zuerst. Künftige Posten nur,
 * wenn schon etwas darauf gezahlt ist; year = nur Zeiträume dieses Jahres.
 */
export function paymentList(charges: Charge[], now: Date, year?: number) {
  const rows = charges
    .filter((c) => (c.dueDate <= now || c.payments.length > 0) && (!year || c.period.getUTCFullYear() === year))
    .sort((a, b) => +a.period - +b.period || +a.dueDate - +b.dueDate || a.type.localeCompare(b.type))
    .map((c) => {
      const payments = c.payments.map((p) => ({ date: p.date, amount: cents(Number(p.amount)), payer: p.counterparty?.trim() || null })).sort((a, b) => +a.date - +b.date);
      const due = cents(Number(c.amount));
      return { type: c.type, period: c.period, description: c.description, dueDate: c.dueDate, due, payments, open: cents(due - payments.reduce((s, p) => s + p.amount, 0)) };
    });
  const sum = (f: (r: (typeof rows)[number]) => number) => cents(rows.reduce((s, r) => s + f(r), 0));
  return { rows, due: sum((r) => r.due), paid: sum((r) => r.payments.reduce((s, p) => s + p.amount, 0)), open: sum((r) => r.open) };
}
