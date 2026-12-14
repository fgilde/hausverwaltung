// Anlage V (#205): Werbungskosten einer Kostenposition. Ist nur ein Teil abziehbar (z. B. Zinsanteil
// einer Kaufpreisrente), zählt der hinterlegte Betrag, sonst der volle Betrag.
export function deductibleAmount(c: { amount: number; taxDeductible: number | null }): number {
  return c.taxDeductible ?? c.amount;
}
