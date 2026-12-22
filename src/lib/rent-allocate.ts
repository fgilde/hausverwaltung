// Umsatz-Assistent: Eingang auf offene Posten eines Vertrags verteilen (Server und Browser).

export type RentRow = { id: string; month: string; type: string; open: number };

/** auto: übliche Monatsmiete erkennen, sonst Rückstände zuerst · arrears: Rückstände zuerst · month: nur Zahlungsmonat */
export type RentMode = "auto" | "arrears" | "month";

const r2 = (n: number) => Math.round(n * 100) / 100;
const rank = (t: string) => (t === "MIETE" ? 0 : t === "NEBENKOSTEN" ? 1 : 2);
export const nextMonth = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7);

/** Ab diesem Anteil am offenen Monat gilt eine Zahlung als dessen Miete (Rest bleibt offen). */
const REGULAR = 0.9;

/**
 * Entspricht der Betrag (fast) einem offenen Monat, geht er dorthin: Zahlungsmonat, bei Zahlung ab dem 20. auch der
 * Folgemonat, danach der älteste genau passende Monat. Sonst Rückstände zuerst, je Monat Miete vor Nebenkosten; eine
 * Überzahlung geht auf die Nebenkosten des Zahlungsmonats. So zerfällt eine Monatsmiete nicht in alte Kleinstbeträge.
 */
export function allocateRent(amount: number, date: string, rows: RentRow[], mode: RentMode = "auto"): Record<string, number> {
  const month = date.slice(0, 7);
  const open = rows.filter((r) => r.open > 0.004);
  const sum = (m: string) => r2(open.filter((r) => r.month === m).reduce((s, r) => s + r.open, 0));
  const exact = (m: string) => sum(m) > 0 && Math.abs(sum(m) - amount) < 0.005;
  const regular = (m: string) => sum(m) >= amount - 0.005 && amount >= sum(m) * REGULAR;
  const past = [...new Set(open.map((r) => r.month))].filter((m) => m < month).sort();
  const near = [month, ...(Number(date.slice(8, 10)) >= 20 ? [nextMonth(month)] : [])];
  const target = mode === "month" ? month : mode === "arrears" ? undefined : (near.find(exact) ?? near.find(regular) ?? past.find(exact));

  const out: Record<string, number> = {};
  let rest = r2(amount);
  const seq = open
    .filter((r) => (target ? r.month === target : r.month <= month))
    .sort((a, b) => a.month.localeCompare(b.month) || rank(a.type) - rank(b.type));
  for (const r of seq) {
    if (rest <= 0.004) break;
    const take = r2(Math.min(r.open, rest));
    out[r.id] = take;
    rest = r2(rest - take);
  }
  if (rest > 0.004) {
    const nk = rows.find((r) => r.month === (target ?? month) && r.type === "NEBENKOSTEN");
    if (nk) out[nk.id] = r2((out[nk.id] ?? 0) + rest);
  }
  return out;
}
