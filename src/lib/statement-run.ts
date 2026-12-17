// Ablauf nach der Betriebskostenabrechnung: Festschreiben, Fristen, Fälligkeit, neue Vorauszahlung.

const DAY = 86_400_000;

/** JSON eines festgeschriebenen StatementResult wieder mit Date-Objekten (ISO-Zeitstempel). */
export function reviveStatement<T>(json: unknown): T {
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  return JSON.parse(JSON.stringify(json), (_k, v) => (typeof v === "string" && iso.test(v) ? new Date(v) : v)) as T;
}

/**
 * Abrechnungsfrist § 556 Abs. 3 BGB: Ablauf des zwölften Monats nach Ende des Abrechnungszeitraums
 * (Ende 31.12.2025 → 31.12.2026). Danach sind Nachforderungen ausgeschlossen (außer ohne Verschulden).
 */
export function statementDeadline(periodEnd: Date): Date {
  return new Date(Date.UTC(periodEnd.getUTCFullYear(), periodEnd.getUTCMonth() + 13, 0));
}

/** Tage bis zur Fälligkeit einer Nachzahlung ab Zugang der Abrechnung. */
export const PAYMENT_DAYS = 30;

/** Fälligkeit der Nachzahlung: Zugang (sonst Versand, sonst heute) + 30 Tage. */
export function settlementDue(l: { deliveredAt?: Date | null; sentAt?: Date | null }, now = new Date()): Date {
  const base = l.deliveredAt ?? l.sentAt ?? now;
  const d = new Date(base.getTime() + PAYMENT_DAYS * DAY);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Erster des Monats nach `d` (UTC). */
export function nextMonthStart(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

export const HEATING_COST_TYPES = ["HEIZUNG", "WARMWASSER"];

/**
 * Neue monatliche Vorauszahlung (§ 560 Abs. 4 BGB): umgelegte Kosten je aktivem Monat, auf volle Euro
 * aufgerundet; getrennt nach Heiz-/Warmwasserkosten und übrigen Betriebskosten, falls der Vertrag beide
 * Vorauszahlungen führt. null, wenn der Vertrag im Jahr nicht aktiv war.
 */
export function prepaymentProposal(
  items: { costId: string; amount: number }[],
  costType: (costId: string) => string | undefined,
  monthsActive: number,
): { heating: number; other: number; total: number } | null {
  if (monthsActive <= 0) return null;
  let heating = 0;
  let other = 0;
  for (const i of items) {
    if (HEATING_COST_TYPES.includes(costType(i.costId) ?? "")) heating += i.amount;
    else other += i.amount;
  }
  const up = (n: number) => Math.max(0, Math.ceil(n / monthsActive - 1e-9));
  const h = up(heating);
  const o = up(other);
  return { heating: h, other: o, total: up(heating + other) };
}

export type CreditOpenCharge = { id: string; dueDate: Date; open: number };

/**
 * Guthaben mit offenen Sollstellungen verrechnen: älteste Fälligkeit zuerst. Liefert die Teilbeträge
 * je Sollstellung oder null, wenn die offenen Posten nicht für das ganze Guthaben reichen.
 */
export function offsetCredit(credit: number, charges: CreditOpenCharge[]): { chargeId: string; amount: number }[] | null {
  let rest = Math.round(credit * 100);
  const out: { chargeId: string; amount: number }[] = [];
  for (const c of [...charges].sort((a, b) => +a.dueDate - +b.dueDate)) {
    if (rest <= 0) break;
    const take = Math.min(rest, Math.round(c.open * 100));
    if (take <= 0) continue;
    out.push({ chargeId: c.id, amount: take / 100 });
    rest -= take;
  }
  return rest > 0 ? null : out;
}

export type StatementStatus = "OPEN" | "FINAL" | "SENT";
