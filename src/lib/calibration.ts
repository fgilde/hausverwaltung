/**
 * Eichfristen je Zählerart in Jahren (Anlage 7 MessEV), Vorschlag für die Eingabe (#162):
 * Kaltwasser 6, Warmwasser und Wärme 5, Gas (Balgengaszähler) und Strom (elektronisch) 8.
 */
export const CALIBRATION_YEARS: Record<string, number> = { WASSER_KALT: 6, WASSER_WARM: 5, WAERME: 5, GAS: 8, STROM: 8 };

/** Ende der Eichfrist aus dem Eichjahr: 31.12. des Ablaufjahres (§ 34 Abs. 2 MessEV), YYYY-MM-DD; null = unbekannt. */
export function calibrationEnd(type: string, year: number): string | null {
  const years = CALIBRATION_YEARS[type];
  if (!years || !Number.isInteger(year) || year < 1990 || year > 2100) return null;
  return `${year + years}-12-31`;
}
