// Handwerker: Zuordnung der Bankbuchungen über den Namen, unter dem er in den Buchungen steht.

/** Suchbegriffe aus „Name in Bankbuchungen“ (kommagetrennt); zu kurze Begriffe entfallen. */
export function bankTerms(bankName: string | null | undefined): string[] {
  return [
    ...new Set(
      (bankName ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length >= 3),
    ),
  ];
}

/** Passt eine Buchung zu einem der Begriffe (Gegenpartei oder Buchungstext, ohne Groß-/Kleinschreibung)? */
export function matchesTerms(
  p: { counterparty: string | null; note: string | null; reference: string | null },
  terms: string[],
): boolean {
  const hay = [p.counterparty, p.note, p.reference].filter(Boolean).join("\n").toLowerCase();
  return terms.some((t) => hay.includes(t.toLowerCase()));
}

/** Ausgaben minus Erstattungen, auf den Cent. */
export function paymentBalance(ps: { amount: number; direction: string }[]): number {
  return Math.round(ps.reduce((s, p) => s + (p.direction === "AUSGANG" ? p.amount : -p.amount), 0) * 100) / 100;
}
