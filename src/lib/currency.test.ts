import { describe, expect, it } from "vitest";
import { Currency } from "@prisma/client";
import { parseCamt053 } from "@/lib/adapters/bankImport";
import { CURRENCIES, isCurrency, matchesLedgerCurrency, showCurrencyColumn, supportsEuroExports } from "@/lib/currency";
import { money } from "@/lib/format";
import { encodeWinAnsi, simplePdf } from "@/lib/pdf";
import de from "../../messages/de.json";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";

describe("CZK ledger", () => {
  it("formats the original value in CZK and preserves the default EUR behavior", () => {
    expect(money(1234.5, "en", "CZK")).toBe("1\u00a0234,50\u00a0Kč");
    expect(money(1234.5, "en", "CZK", true)).toBe("1\u00a0234,50\u00a0CZK");
    expect(simplePdf("Statement", [money(1234.5, "en", "CZK", true)]).toString("latin1"))
      .toContain("1\u00a0234,50\u00a0CZK");
    expect(money(1234.5, "en")).toBe("€1,234.50");
  });

  it("keeps the declared CAMT currency and rejects a mixed-currency CZK import", () => {
    const xml = `<Document><BkToCstmrStmt><Stmt>
      <Acct><Ccy>CZK</Ccy></Acct>
      <Ntry><Amt Ccy="CZK">1234.50</Amt></Ntry>
      <Ntry><Amt Ccy="EUR">1234.50</Amt></Ntry>
      <Ntry><Amt>25.00</Amt></Ntry>
    </Stmt></BkToCstmrStmt></Document>`;
    const entries = parseCamt053(xml);
    expect(entries.map(({ amount, currency }) => [amount, currency]))
      .toEqual([[1234.5, "CZK"], [1234.5, "EUR"], [25, "CZK"]]);
    expect(entries.every((entry) => matchesLedgerCurrency(entry.currency, "CZK"))).toBe(false);
    expect(matchesLedgerCurrency(undefined, "CZK")).toBe(false);
    expect(matchesLedgerCurrency(undefined, "EUR")).toBe(true);
  });
});

describe("CHF ledger", () => {
  it("formats CHF in de-CH and prints the ISO code in PDF", () => {
    expect(money(1234.5, "en", "CHF")).toBe("CHF\u00a01'234.50");
    expect(money(1234.5, "de", "CHF", true)).toBe("CHF\u00a01'234.50");
    expect(simplePdf("Statement", [money(1234.5, "de", "CHF", true)]).toString("latin1"))
      .toContain("CHF");
  });

  it("requires an explicit match in imports", () => {
    expect(matchesLedgerCurrency("CHF", "CHF")).toBe(true);
    expect(matchesLedgerCurrency("RON", "CHF")).toBe(false);
    expect(matchesLedgerCurrency(undefined, "CHF")).toBe(false);
  });
});

describe("UAH ledger", () => {
  it("formats UAH in uk-UA for every UI language", () => {
    for (const locale of ["de", "en", "pt-BR"]) expect(money(1234567.5, locale, "UAH")).toBe("1\u00a0234\u00a0567,50\u00a0₴");
  });

  it("prints the ISO code in PDF, because WinAnsi has no ₴", () => {
    const amount = money(1234.5, "de", "UAH", true);
    expect(amount).toBe("1\u00a0234,50\u00a0UAH");
    expect(encodeWinAnsi(amount)).toBe(amount);
    expect(simplePdf("Statement", [amount]).toString("latin1")).toContain(amount);
  });

  it("requires an explicit match in imports", () => {
    expect(matchesLedgerCurrency("UAH", "UAH")).toBe(true);
    expect(matchesLedgerCurrency("EUR", "UAH")).toBe(false);
    expect(matchesLedgerCurrency("UAH", "EUR")).toBe(false);
    expect(matchesLedgerCurrency(undefined, "UAH")).toBe(false);
  });

  it("labels CSV exports and blocks the EUR-only exports", () => {
    expect(isCurrency("UAH")).toBe(true);
    expect(showCurrencyColumn("UAH")).toBe(true);
    expect(supportsEuroExports("UAH")).toBe(false);
  });
});

describe("currency list", () => {
  it("matches the database enum and has a label in every language", () => {
    expect([...CURRENCIES].sort()).toEqual(Object.keys(Currency).sort());
    for (const messages of [de, en, ptBR]) {
      expect(Object.keys(messages.settings.currencyOptions).sort()).toEqual([...CURRENCIES].sort());
      for (const code of CURRENCIES) expect(messages.settings.currencyInvalid).toContain(code);
    }
  });
});
