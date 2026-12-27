import { payerMatches, referenceMatches, type Payer } from "@/lib/bank-booking";

// Umsatz-Assistent: Vorschläge zu einem Umsatz aus Mietern, Verwendungszweck und früheren Zuordnungen.
// Rein, damit testbar. Ein Vorschlag wird nie selbst gebucht.

export type SuggestPayment = { date: Date; amount: number; direction: string; reference: string | null; counterparty: string | null; counterpartyIban: string | null };

export type SuggestLease = { id: string; unitLabel: string; payers: Payer[]; paymentReference: string | null; startDate: Date | null; endDate: Date | null };
export type LeaseWhy = "code" | "iban" | "learned" | "name" | "unit";

const plain = (s: string) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFD");
const fold = (s: string | null | undefined) => plain(s ?? "").replace(/[^a-z0-9]/g, "");
export const ibanKey = (s: string | null | undefined) => {
  const v = (s ?? "").replace(/\s/g, "").toUpperCase();
  return v && !/^0+$/.test(v) ? v : null;
};

/** Steht die Einheit im Text? Banken brechen Wörter um („Muster strasse“), daher ohne Leer- und Satzzeichen; „13. OG“ zählt nicht für „3. OG“. */
export function unitInText(label: string, text: string | null): boolean {
  const l = fold(label);
  if (l.length < 4 || !text) return false;
  return new RegExp(`(?<!\\d)${[...l].join("[^a-z0-9]*")}`).test(plain(text));
}

/**
 * Mietvertrag zum Eingang: Zahlungskennung, IBAN, frühere Zuordnung derselben IBAN, Name, Einheit im Text.
 * Verträge, die am Zahltag laufen (bis drei Monate nach Ende), haben Vorrang; bleibt es mehrdeutig, wird nicht geraten.
 */
export function suggestLease(p: SuggestPayment, leases: SuggestLease[], learned: Map<string, string>): { leaseId: string; why: LeaseWhy } | null {
  if (p.direction !== "EINGANG") return null;
  const iban = ibanKey(p.counterpartyIban);
  const running = (l: SuggestLease) => (!l.startDate || +l.startDate <= +p.date + 45 * 864e5) && (!l.endDate || +l.endDate + 92 * 864e5 >= +p.date);
  const longest = (ls: SuggestLease[]) => {
    const n = Math.max(0, ...ls.map((l) => fold(l.unitLabel).length));
    return ls.filter((l) => fold(l.unitLabel).length === n);
  };
  const steps: [LeaseWhy, () => SuggestLease[]][] = [
    ["code", () => leases.filter((l) => referenceMatches(l.paymentReference, p.reference))],
    ["iban", () => (iban ? leases.filter((l) => l.payers.some((x) => ibanKey(x.iban) === iban)) : [])],
    ["learned", () => (iban && learned.has(iban) ? leases.filter((l) => l.id === learned.get(iban)) : [])],
    ["name", () => leases.filter((l) => l.payers.some((x) => payerMatches({ ...x, iban: null }, p.counterparty, null)))],
    ["unit", () => longest(leases.filter((l) => running(l) && unitInText(l.unitLabel, p.reference)))],
  ];
  for (const [why, find] of steps) {
    const hits = find();
    const now = hits.filter(running);
    if (now.length === 1) return { leaseId: now[0].id, why };
    if (now.length === 0 && hits.length === 1 && why !== "unit") return { leaseId: hits[0].id, why };
  }
  return null;
}

/** Frühere, geprüfte Zuordnung als Vorlage („wie am 04.10.“). */
export type Past<T> = SuggestPayment & { target: T };

const numbers = (s: string | null) => new Set((s ?? "").match(/\d{7,}/g) ?? []);
const words = (s: string | null) => fold((s ?? "").replace(/\d+/g, ""));

/** Beste Vorlage: gleiche Gegenseite (IBAN, sonst Name) oder gleicher Text; Vertragsnummer und Betrag entscheiden. */
export function suggestPast<T>(p: SuggestPayment, past: Past<T>[]): Past<T> | null {
  const iban = ibanKey(p.counterpartyIban);
  const name = fold(p.counterparty);
  const nums = numbers(p.reference);
  const text = words(p.reference);
  let best: { x: Past<T>; score: number } | null = null;
  for (const x of past) {
    if (x.direction !== p.direction) continue;
    const xi = ibanKey(x.counterpartyIban);
    const same = iban && xi ? iban === xi : name.length > 3 && name === fold(x.counterparty);
    const sameText = text.length >= 4 && text === words(x.reference);
    if (!same && !(sameText && (!iban || !xi))) continue;
    const shared = [...numbers(x.reference)].some((n) => nums.has(n));
    const score = (shared ? 4 : 0) + (Math.abs(x.amount - p.amount) < 0.005 ? 2 : 0) + (sameText ? 1 : 0);
    if (!best || score > best.score || (score === best.score && +x.date > +best.x.date)) best = { x, score };
  }
  return best?.x ?? null;
}

export type PaymentState = "open" | "deviation" | "skipped" | "auto" | "autoDone" | "manual" | "legacy";

/** Status eines Umsatzes für Liste und Detail. */
export function paymentState(p: { reviewedAt: Date | null; skippedAt: Date | null; autoAssigned: boolean; expectedAmount: unknown; createdAt: Date }): PaymentState {
  if (p.reviewedAt) return p.autoAssigned ? "autoDone" : +p.reviewedAt === +p.createdAt ? "legacy" : "manual";
  if (p.skippedAt) return "skipped";
  if (p.expectedAmount != null) return "deviation";
  return p.autoAssigned ? "auto" : "open";
}
