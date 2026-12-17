// Kautionsverzinsung: jährlicher Zinseszins, angefangenes Jahr taggenau (#129).

const DAY = 86_400_000;

/**
 * Zins auf die Kaution über die Haltedauer.
 * @param amount Kautionsbetrag
 * @param ratePct Zinssatz % p.a. (null/0 = kein Zins)
 * @param from Erhalten am
 * @param to Rückzahlung/Stichtag (default: from, wenn null → 0 Tage)
 */
export function depositInterest(
  amount: number,
  ratePct: number | null | undefined,
  from: Date | null | undefined,
  to: Date | null | undefined,
): number {
  if (!ratePct || !from) return 0;
  const end = to ?? new Date();
  // § 551 Abs. 3 Satz 4 BGB: die Zinsen erhöhen die Sicherheit → jährlich mitverzinst (#129),
  // je volles Jahr ab Erhalt; das angefangene Jahr taggenau auf den aufgezinsten Betrag.
  let years = 0;
  const anniversary = (n: number) => {
    const d = new Date(from);
    d.setUTCFullYear(d.getUTCFullYear() + n);
    return d;
  };
  while (anniversary(years + 1) <= end) years++;
  const capital = amount * Math.pow(1 + ratePct / 100, years);
  const days = Math.max(0, Math.floor((end.getTime() - anniversary(years).getTime()) / DAY));
  const interest = capital * (1 + (ratePct * days) / (100 * 365)) - amount;
  return Math.round(interest * 100) / 100;
}

/** Höchstbetrag der Mietsicherheit: drei Monatsmieten ohne Vorauszahlungen (§ 551 Abs. 1 BGB). */
export function depositCap(rentCold: number): number {
  return Math.round(rentCold * 3 * 100) / 100;
}

export type DepositInstallment = { no: number; of: number; amount: number; dueDate: Date };

/**
 * Raten nach § 551 Abs. 2 BGB: bis zu drei gleiche Monatsraten, die erste zu Beginn des
 * Mietverhältnisses, die weiteren mit den unmittelbar folgenden Mieten (fällig am 3. des Monats,
 * wie die Sollstellungen). Rundungscent in die letzte Rate.
 */
export function depositInstallments(amount: number, leaseStart: Date, count: 1 | 2 | 3 = 3): DepositInstallment[] {
  const cents = Math.round(amount * 100);
  const part = Math.floor(cents / count);
  return Array.from({ length: count }, (_, i) => ({
    no: i + 1,
    of: count,
    amount: (i === count - 1 ? cents - part * (count - 1) : part) / 100,
    dueDate: i === 0 ? leaseStart : new Date(Date.UTC(leaseStart.getUTCFullYear(), leaseStart.getUTCMonth() + i, 3)),
  }));
}

export type DepositDeductionLike = { amount: unknown; kind: string };

/**
 * Kautionsabrechnung: Kaution + Zinsen − Abzüge (z. B. Schäden, offene Miete) − Einbehalt
 * (für die noch ausstehende Nebenkostenabrechnung). Negativ = Forderung gegen den Mieter.
 */
export function depositSettlement(amount: number, interest: number, deductions: DepositDeductionLike[]) {
  const sum = (k: string) => Math.round(deductions.filter((d) => d.kind === k).reduce((s, d) => s + Number(d.amount), 0) * 100) / 100;
  const deducted = sum("ABZUG");
  const retained = sum("EINBEHALT");
  const payout = Math.round((amount + interest - deducted - retained) * 100) / 100;
  return { total: Math.round((amount + interest) * 100) / 100, deducted, retained, payout };
}
