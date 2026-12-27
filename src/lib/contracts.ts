// Verträge mit Dienstleistern und Versorgern: Arten und Auswertung der Zahlungen.

export const CONTRACT_KINDS = ["VERSORGUNG", "DIENSTLEISTUNG", "WARTUNG", "VERSICHERUNG", "DARLEHEN", "SONSTIGES"] as const;
export type ContractKindKey = (typeof CONTRACT_KINDS)[number];

/**
 * Betragsverlauf: Zahlungen nach Datum, nur die, an denen sich der Betrag ändert (erste immer).
 * `change` in % gegenüber dem vorigen Betrag.
 */
export function amountHistory(payments: { date: Date; amount: number }[]): { date: Date; amount: number; change: number | null }[] {
  const sorted = [...payments].sort((a, b) => +a.date - +b.date);
  const out: { date: Date; amount: number; change: number | null }[] = [];
  for (const p of sorted) {
    const prev = out.at(-1);
    if (prev && Math.abs(prev.amount - p.amount) < 0.005) continue;
    out.push({ date: p.date, amount: p.amount, change: prev && prev.amount ? Math.round(((p.amount - prev.amount) / prev.amount) * 1000) / 10 : null });
  }
  return out;
}

/** Letzter Tag für die Kündigung (Ende minus Frist), null ohne Ende. */
export function noticeDeadline(endDate: Date | null, noticeMonths: number | null): Date | null {
  if (!endDate) return null;
  if (!noticeMonths) return endDate;
  // Monatsende bleibt Monatsende: 31.12. − 3 Monate = 30.09., nicht 01.10.
  const y = endDate.getUTCFullYear();
  const m = endDate.getUTCMonth() - noticeMonths;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(endDate.getUTCDate(), lastDay)));
}

/**
 * Fehlt eine Zahlung? Bei bekanntem Intervall: letzte Zahlung + Intervall + 10 Tage Puffer liegt vor `now`.
 * Ohne Zahlungen zählt der Vertragsbeginn.
 */
export function paymentOverdue(c: { interval: number | null; startDate: Date | null; endDate?: Date | null; active: boolean }, lastPayment: Date | null, now: Date): boolean {
  if (!c.active || !c.interval) return false;
  const base = lastPayment ?? c.startDate;
  if (!base) return false;
  const due = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + c.interval, base.getUTCDate() + 10));
  // Buchung nach Vertragsende (ohne Puffer) steht nicht mehr aus
  if (c.endDate && new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + c.interval, base.getUTCDate())) > c.endDate) return false;
  return due < now;
}
