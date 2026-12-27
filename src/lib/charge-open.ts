// Offener Betrag einer Sollstellung, ohne den Teil, der nicht weiter verfolgt wird (Server und Browser).

type Amounts = { amount: unknown; waivedAmount: unknown; payments: { amount: unknown }[] };

const r2 = (n: number) => Math.round(n * 100) / 100;

export const chargePaid = (c: Pick<Amounts, "payments">) => r2(c.payments.reduce((s, p) => s + Number(p.amount), 0));

/** Noch zu verfolgen; negativ bei Überzahlung. Ein erlassener Rest mindert nur, was offen ist. */
export function chargeOpen(c: Amounts): number {
  const open = r2(Number(c.amount) - chargePaid(c));
  return open > 0 ? Math.max(0, r2(open - Number(c.waivedAmount ?? 0))) : open;
}

/** Nicht verfolgter Teil des Rests: bleibt unbezahlt, zählt aber nicht mehr zu offen. */
export function waivedRest(c: Amounts): number {
  const rest = r2(Number(c.amount) - chargePaid(c));
  return rest > 0 ? r2(rest - Math.max(0, chargeOpen(c))) : 0;
}

/** Ist der offene Rest (ganz) erledigt, ohne bezahlt zu sein? */
export const isWaived = (c: Amounts) => Number(c.waivedAmount ?? 0) > 0 && Number(c.amount) - chargePaid(c) > 0.004 && chargeOpen(c) < 0.005;

/** Bis zu diesem Anteil an der Monatsmiete gilt ein Rest als gering. */
export const SMALL_REST = 0.1;
export const isSmallRest = (open: number, due: number) => open > 0.004 && open <= due * SMALL_REST + 0.004;

type Item = { id: string; group: string | null; type: string; due: number; open: number; overdue: boolean };

/** Überfällige Miet- und Nebenkostenposten, deren Rest im Monat des Vertrags gering ist. */
export function smallRests<T extends Item>(items: T[]): T[] {
  const months = new Map<string, T[]>();
  for (const i of items) if (i.group && (i.type === "MIETE" || i.type === "NEBENKOSTEN")) months.set(i.group, [...(months.get(i.group) ?? []), i]);
  return [...months.values()].flatMap((list) => {
    const open = list.reduce((s, i) => s + Math.max(0, i.open), 0);
    return isSmallRest(r2(open), list.reduce((s, i) => s + i.due, 0)) ? list.filter((i) => i.open > 0.004 && i.overdue) : [];
  });
}
