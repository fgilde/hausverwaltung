/** Jahr aus der Adresszeile; Unsinn („99999“, „abc“) wird zum Vorgabewert statt zum Serverfehler. */
export function yearParam(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1900 && n <= 2200 ? n : fallback;
}

/** Monat aus der Adresszeile, 0-basiert (0–11). */
export function monthParam(v: unknown, fallback: number): number {
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 11 ? n : fallback;
}
