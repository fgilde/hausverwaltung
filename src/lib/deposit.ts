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
