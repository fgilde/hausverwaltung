// Rendite je Wohnung (Wohnungsakte): Anteil am Objekt nach Wohnfläche.

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (a: number, b: number | null) => (b != null && b > 0 ? Math.round((a / b) * 10000) / 100 : null);

export type UnitYieldInput = {
  area: number;
  /** Wohnfläche aller Einheiten des Objekts. */
  totalArea: number;
  /** Soll-Kaltmiete × 12 (laufender Vertrag), 0 bei Leerstand. */
  rentColdAnnual: number;
  purchasePrice: number | null;
  purchaseCosts: number | null;
  /** Nicht umlagefähige Kosten des Objekts im Bezugsjahr (ohne Schuldzinsen). */
  costsOther: number;
  /** Maßnahmenkosten der Wohnung insgesamt (nur Anzeige). */
  measureCosts: number;
};

/**
 * Kaufpreis, Investition und nicht umlagefähige Kosten anteilig nach Wohnfläche; Bruttorendite = Kaltmiete /
 * Kaufpreisanteil, Nettorendite = (Kaltmiete − Kostenanteil) / Investitionsanteil, Kaufpreisfaktor.
 */
export function unitYield(o: UnitYieldInput) {
  const share = o.totalArea > 0 ? o.area / o.totalArea : 0;
  const price = o.purchasePrice != null && o.purchasePrice > 0 ? r2(o.purchasePrice * share) : null;
  const investment = price != null ? r2(price + (o.purchaseCosts ?? 0) * share) : null;
  const costsShare = r2(o.costsOther * share);
  const noi = r2(o.rentColdAnnual - costsShare);
  return {
    share: Math.round(share * 10000) / 100,
    price,
    investment,
    costsShare,
    measureCosts: r2(o.measureCosts),
    noi,
    gross: pct(o.rentColdAnnual, price),
    net: pct(noi, investment),
    factor: price != null && o.rentColdAnnual > 0 ? Math.round((price / o.rentColdAnnual) * 10) / 10 : null,
  };
}
