// Wiederkehrende Ausgaben (Issue 03): Bankausgänge an Regeln erkennen und als Kosten erfassen.
import { foldText } from "@/lib/bank-booking";

export type ExpenseRuleLike = {
  id: string;
  matchIban: string | null;
  matchName: string | null;
  matchText: string | null;
  expectedAmount: unknown;
  active: boolean;
};

export type OutgoingBooking = {
  amount: number;
  direction: string;
  reference?: string | null;
  counterparty?: string | null;
  counterpartyIban?: string | null;
};

const iban = (s: string) => s.replace(/\s/g, "").toUpperCase();

/**
 * Passt die Ausgabe zur Regel? Alle angegebenen Merkmale müssen passen (IBAN gleich, Name bzw.
 * Text im Empfänger bzw. Verwendungszweck enthalten), mindestens eins muss angegeben sein.
 * Der Betrag zählt nicht: Abschläge ändern sich.
 */
export function ruleMatches(r: ExpenseRuleLike, e: OutgoingBooking): boolean {
  if (!r.active || e.direction !== "AUSGANG") return false;
  if (!r.matchIban && !r.matchName && !r.matchText) return false;
  if (r.matchIban && (!e.counterpartyIban || iban(e.counterpartyIban) !== iban(r.matchIban))) return false;
  if (r.matchName && !foldText(e.counterparty ?? "").includes(foldText(r.matchName))) return false;
  if (r.matchText && !foldText(e.reference ?? "").includes(foldText(r.matchText))) return false;
  return true;
}

/** Spezifischste passende Regel (meiste Merkmale), bei Gleichstand die erste. */
export function findRule<R extends ExpenseRuleLike>(rules: R[], e: OutgoingBooking): R | null {
  const score = (r: R) => Number(!!r.matchIban) + Number(!!r.matchName) + Number(!!r.matchText);
  return rules.filter((r) => ruleMatches(r, e)).sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Abweichung vom erwarteten Betrag in Prozent (null = kein Erwartungswert). */
export function amountDeviation(r: ExpenseRuleLike, amount: number): number | null {
  const exp = r.expectedAmount == null ? null : Number(r.expectedAmount);
  if (!exp) return null;
  return Math.round(((amount - exp) / exp) * 1000) / 10;
}

/** Standard-Toleranz in %, wenn die Regel keine eigene hat. */
export const DEFAULT_TOLERANCE_PCT = 5;

/** Weicht der Betrag über die Toleranz hinaus vom erwarteten ab? */
export function deviates(r: ExpenseRuleLike & { tolerancePct?: number | null }, amount: number): boolean {
  const dev = amountDeviation(r, amount);
  return dev != null && Math.abs(dev) > (r.tolerancePct ?? DEFAULT_TOLERANCE_PCT);
}
