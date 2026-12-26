// Vertrag zu einer Kontobewegung: Kunden- oder Vertragsnummer im Verwendungszweck zuerst
// (mehrere Verträge können über dieselbe IBAN abbuchen, z. B. Stadtwerke Wasser und Abwasser),
// dann gleiche IBAN und gleicher Betrag, dann gleiche IBAN.

import { ibanKey } from "@/lib/payment-suggest";

export type ContractLike = { id: string; iban: string | null; customerNo: string | null; contractNo: string | null; amount: unknown };
type PaymentLike = { counterpartyIban: string | null; reference: string | null; amount: unknown };

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const alnum = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Steht die Nummer im Verwendungszweck? Reine Ziffernfolgen auch mit führenden Nullen oder Leerzeichen dazwischen. */
function numberIn(no: string | null, reference: string | null): boolean {
  const d = digits(no).replace(/^0+/, "");
  if (d.length >= 6 && /^[\d\s./-]+$/.test(no ?? "")) return digits(reference).includes(d);
  const a = alnum(no);
  return a.length >= 6 && alnum(reference).includes(a);
}

export function pickContract<C extends ContractLike>(contracts: C[], p: PaymentLike): C | undefined {
  const byNo = contracts.find((c) => numberIn(c.customerNo, p.reference) || numberIn(c.contractNo, p.reference));
  if (byNo) return byNo;
  const iban = ibanKey(p.counterpartyIban);
  if (!iban) return undefined;
  const same = contracts.filter((c) => ibanKey(c.iban) === iban);
  return same.find((c) => c.amount != null && Math.abs(Number(c.amount) - Math.abs(Number(p.amount))) < 0.005) ?? same[0];
}
