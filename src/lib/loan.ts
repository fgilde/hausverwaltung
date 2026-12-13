// Darlehen: Annuitäten- oder endfälliges Darlehen, Zins und Tilgung je Kalenderjahr.
// Monatlich nachschüssig: erste Rate im Monat nach der Auszahlung, Zins = Restschuld × Satz / 12.

export type LoanLike = {
  amount: unknown; // Darlehensbetrag
  interestRate: unknown; // Sollzins % p. a.
  monthlyPayment: unknown; // Rate (Zins + Tilgung) pro Monat; 0 = endfällig (nur Zins)
  startDate: Date; // Auszahlung
};

export type LoanYear = { interest: number; principal: number; balanceEnd: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Zins, Tilgung und Restschuld zum Jahresende für ein Kalenderjahr. */
export function loanYear(loan: LoanLike, year: number): LoanYear {
  const rate = Number(loan.interestRate) / 100 / 12;
  const pay = Number(loan.monthlyPayment);
  let balance = Number(loan.amount);
  let interest = 0;
  let principal = 0;
  const first = { y: loan.startDate.getUTCFullYear(), m: loan.startDate.getUTCMonth() + 1 };
  for (let y = first.y, m = first.m; y <= year && balance > 0.005; m++) {
    if (m > 11) {
      m = 0;
      y++;
      if (y > year) break;
    }
    const i = r2(balance * rate);
    const p = pay > 0 ? Math.min(balance, r2(pay - i)) : 0;
    if (pay > 0 && p <= 0) throw new Error("Rate deckt den Zins nicht");
    balance = r2(balance - p);
    if (y === year) {
      interest += i;
      principal += p;
    }
  }
  if (year < first.y) return { interest: 0, principal: 0, balanceEnd: 0 };
  return { interest: r2(interest), principal: r2(principal), balanceEnd: r2(balance) };
}

/** Monatsrate aus anfänglicher Tilgung: Betrag × (Zins + Tilgung) / 12. */
export function annuityFromInitialRepayment(amount: number, interestPct: number, repaymentPct: number): number {
  return r2((amount * (interestPct + repaymentPct)) / 100 / 12);
}
