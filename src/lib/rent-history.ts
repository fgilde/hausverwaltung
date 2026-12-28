/**
 * Wohnraum (#306): dort ist eine freie Anpassung ohne Staffel, Index oder Zustimmung (§§ 557 ff. BGB) in der Regel
 * unzulässig. Sie bleibt möglich (z. B. einvernehmlich), der Dialog warnt deutlich.
 */
export function residentialUnit(unitType: string): boolean {
  return unitType === "WOHNUNG" || unitType === "ZIMMER";
}

/**
 * Anfangsmiete beim Anwenden einer Anpassung sichern (#305): ist sie noch nicht erfasst, gilt bis jetzt die
 * bisherige Kaltmiete. Schon erfasst: unverändert lassen.
 */
export function keepStartRent(lease: { rentCold: unknown; rentColdStart: unknown }): number {
  return Number(lease.rentColdStart ?? lease.rentCold);
}
