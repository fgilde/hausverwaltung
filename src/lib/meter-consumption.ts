/**
 * Verbrauch zwischen Ablesungen und Plausibilität (#320): kein Verbrauch, gesunkener Stand oder mehr als
 * 30 % Abweichung zum Vorjahr. Verglichen wird der Tagesverbrauch zweier etwa jährlicher Zeiträume, damit
 * Zwischenablesungen (Mieterwechsel) und unterschiedliche Ablesetage nicht täuschen.
 */
export type Reading = { id: string; date: Date; value: number };
export type Consumption = {
  id: string;
  /** Verbrauch seit der vorigen Ablesung; null bei der ersten */
  amount: number | null;
  days: number | null;
  /** Abweichung zum vorigen Jahreszeitraum in Prozent (Tagesverbrauch) */
  deltaPct: number | null;
  warning: "none" | "negative" | "deviation" | null;
};

const DAY = 86_400_000;
const YEARLY = 300; // Tage, ab denen ein Zeitraum als Jahreszeitraum gilt
export const DEVIATION_LIMIT = 30;

export function consumptions(readings: Reading[]): Map<string, Consumption> {
  const asc = [...readings].sort((a, b) => a.date.getTime() - b.date.getTime());
  const out = new Map<string, Consumption>();
  let lastYearly: { rate: number } | null = null;
  asc.forEach((r, i) => {
    const prev = asc[i - 1];
    if (!prev) return out.set(r.id, { id: r.id, amount: null, days: null, deltaPct: null, warning: null });
    const amount = Math.round((r.value - prev.value) * 10_000) / 10_000;
    const days = Math.round((r.date.getTime() - prev.date.getTime()) / DAY);
    let deltaPct: number | null = null;
    let warning: Consumption["warning"] = null;
    if (amount < 0) warning = "negative";
    else if (amount === 0 && days > 0) warning = "none";
    if (days >= YEARLY && amount >= 0) {
      const rate = amount / days;
      if (lastYearly && lastYearly.rate > 0) {
        deltaPct = Math.round(((rate - lastYearly.rate) / lastYearly.rate) * 100);
        if (!warning && Math.abs(deltaPct) > DEVIATION_LIMIT) warning = "deviation";
      }
      lastYearly = { rate };
    }
    out.set(r.id, { id: r.id, amount, days, deltaPct, warning });
  });
  return out;
}
