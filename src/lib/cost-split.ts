// Aufteilung einer Buchung auf mehrere Konten, Wohnungen oder Maßnahmen.

const cents = (n: number) => Math.round(n * 100) / 100;

/** Rest, der noch keinem Teil zugeordnet ist. */
export const splitRest = (total: number, amounts: number[]) => cents(total - amounts.reduce((s, x) => s + x, 0));

/** Gehen die Teile genau auf? */
export const splitFits = (total: number, amounts: number[]) => Math.abs(splitRest(total, amounts)) < 0.005;

/** Teile mit gleichem Ziel (Konto, Objekt, Wohnung) zusammenfassen. */
export function mergeParts<T extends { amount: number }>(parts: T[], key: (p: T) => string): T[] {
  const out = new Map<string, T>();
  for (const p of parts) {
    const k = key(p);
    const x = out.get(k);
    out.set(k, x ? { ...x, amount: cents(x.amount + p.amount) } : p);
  }
  return [...out.values()];
}

/**
 * Vertrags- oder Kundennummer im Verwendungszweck, an der wiederkehrende Buchungen desselben Empfängers zu
 * unterscheiden sind: kommt in einer früheren Buchung vor, aber nicht in allen. Sonst leer.
 */
export function ruleNumber(reference: string | null | undefined, others: (string | null)[]): string {
  const nums = (s: string | null | undefined) => new Set(s?.match(/\d{6,}/g) ?? []);
  const rest = others.map(nums);
  return [...nums(reference)]
    .filter((n) => rest.some((x) => x.has(n)) && rest.some((x) => !x.has(n)))
    .sort((a, b) => rest.filter((x) => x.has(b)).length - rest.filter((x) => x.has(a)).length || b.length - a.length)[0] ?? "";
}
