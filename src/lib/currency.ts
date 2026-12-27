export const CURRENCIES = ["EUR", "CZK", "CHF", "UAH"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(value: unknown): value is Currency {
  return CURRENCIES.some((currency) => currency === value);
}

export function supportsEuroExports(currency: Currency): boolean {
  return currency === "EUR";
}

// Ledgers in non-EUR currencies (CZK, CHF, UAH) require the source entry's
// currency to match explicitly; only EUR ledgers tolerate unlabeled entries.
export function matchesLedgerCurrency(source: string | undefined, currency: Currency): boolean {
  return source ? source === currency : currency === "EUR";
}

// Show a currency column/label in CSV exports for non-EUR ledgers.
export function showCurrencyColumn(currency: Currency): boolean {
  return currency !== "EUR";
}
