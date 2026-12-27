// Offene Posten je Mietvertrag und Monat zusammenfassen. Rein, damit testbar.

type Item = { key: string; month: string; type: string; open: number };
export type OpenMonth = { month: string; rent: number; nk: number; other: number; sum: number };
export type OpenGroup<T> = { key: string; items: T[]; months: OpenMonth[]; rent: number; nk: number; sum: number; /** gleicher Betrag in jedem von mehreren Monaten */ each: number | null };

const r2 = (n: number) => Math.round(n * 100) / 100;

export type MonthTotals = Record<string, { due: number; paid: number }>;

/** Soll und Gezahltes je Vertrag, Monat und Art (`Vertrag|JJJJ-MM|Art`), auch für schon bezahlte Posten. */
export function monthTotals(items: { key: string; month: string; type: string; due: number; paid: number }[]): MonthTotals {
  const out: MonthTotals = {};
  for (const i of items) {
    const x = (out[`${i.key}|${i.month}|${i.type}`] ??= { due: 0, paid: 0 });
    x.due = r2(x.due + i.due);
    x.paid = r2(x.paid + i.paid);
  }
  return out;
}

/** Gruppen nach offener Summe, größte zuerst; Monate aufsteigend. */
export function groupOpenItems<T extends Item>(items: T[]): OpenGroup<T>[] {
  const by = new Map<string, T[]>();
  for (const i of items) by.set(i.key, [...(by.get(i.key) ?? []), i]);
  return [...by]
    .map(([key, list]) => {
      const of = (xs: T[], f: (t: string) => boolean) => r2(xs.filter((x) => f(x.type)).reduce((s, x) => s + x.open, 0));
      const months = [...new Set(list.map((x) => x.month))].sort().map((month) => {
        const xs = list.filter((x) => x.month === month);
        const rent = of(xs, (t) => t === "MIETE");
        const nk = of(xs, (t) => t === "NEBENKOSTEN");
        const other = of(xs, (t) => t !== "MIETE" && t !== "NEBENKOSTEN");
        return { month, rent, nk, other, sum: r2(rent + nk + other) };
      });
      const sum = r2(months.reduce((s, m) => s + m.sum, 0));
      return {
        key, items: list, months, sum, rent: r2(months.reduce((s, m) => s + m.rent, 0)), nk: r2(months.reduce((s, m) => s + m.nk, 0)),
        each: months.length > 1 && months.every((m) => Math.abs(m.sum - months[0].sum) < 0.005) ? months[0].sum : null,
      };
    })
    .sort((a, b) => b.sum - a.sum);
}
