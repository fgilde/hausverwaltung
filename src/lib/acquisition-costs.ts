// Erwerbsnebenkosten eines Objekts (Grunderwerbsteuer, Notar, Grundbuch, Makler …): Teil der Investition
// in der Rendite. Steuerlich gehören sie – außer Finanzierungskosten – zu den Anschaffungskosten und damit
// anteilig (Gebäudeanteil) in die AfA-Bemessungsgrundlage; Finanzierungskosten sind sofort abziehbar.

export const ACQUISITION_KINDS = ["GRUNDERWERBSTEUER", "NOTAR", "GRUNDBUCH", "MAKLER", "GUTACHTEN", "FINANZIERUNG", "SONSTIGES"] as const;
export type AcquisitionKind = (typeof ACQUISITION_KINDS)[number];

const r2 = (n: number) => Math.round(n * 100) / 100;

export type AcquisitionTotals = {
  /** alle Posten (Investition) */
  total: number;
  /** ohne Finanzierung: Anschaffungsnebenkosten */
  capitalized: number;
  /** Finanzierungskosten (sofort abziehbar) */
  financing: number;
  byKind: Partial<Record<AcquisitionKind, number>>;
};

/** Summen der Posten; ohne Posten zählt das alte Summenfeld `fallback` als Anschaffungsnebenkosten. */
export function acquisitionTotals(items: { kind: string; amount: unknown }[], fallback?: number | null): AcquisitionTotals {
  if (!items.length) {
    const f = fallback != null && fallback > 0 ? r2(fallback) : 0;
    return { total: f, capitalized: f, financing: 0, byKind: f ? { SONSTIGES: f } : {} };
  }
  const byKind: Partial<Record<AcquisitionKind, number>> = {};
  for (const i of items) byKind[i.kind as AcquisitionKind] = r2((byKind[i.kind as AcquisitionKind] ?? 0) + Number(i.amount));
  const total = r2(items.reduce((s, i) => s + Number(i.amount), 0));
  const financing = byKind.FINANZIERUNG ?? 0;
  return { total, capitalized: r2(total - financing), financing, byKind };
}

/** AfA-Vorschlag: (Kaufpreis + Anschaffungsnebenkosten) × Gebäudeanteil; null ohne Kaufpreis oder Anteil. */
export function suggestedAfaBasis(price: number | null | undefined, capitalized: number, buildingSharePct: number | null | undefined) {
  if (!price || price <= 0 || buildingSharePct == null || buildingSharePct <= 0 || buildingSharePct > 100) return null;
  return r2(((price + capitalized) * buildingSharePct) / 100);
}

/** Finanzierungskosten eines Jahres (Datum des Postens bzw. der Zahlung). */
export function financingInYear(items: { kind: string; amount: unknown; date: Date }[], year: number) {
  return r2(items.filter((i) => i.kind === "FINANZIERUNG" && i.date.getUTCFullYear() === year).reduce((s, i) => s + Number(i.amount), 0));
}
