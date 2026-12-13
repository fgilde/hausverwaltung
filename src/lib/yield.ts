// Rendite eines Objekts: Kennzahlen aus Kaufdaten, Ist-Werten eines Jahres und Darlehen.

export type YieldInputYear = {
  year: number;
  rentCold: number; // Ist-Kaltmiete (gezahlt, Zuflussprinzip wie Anlage V)
  umlagen: number; // Ist-Nebenkosten (Vorauszahlungen, Nachzahlungen − Erstattungen)
  costsAllocable: number; // umlagefähige Kosten
  costsOther: number; // nicht umlagefähige Kosten ohne Schuldzinsen
  interest: number;
  principal: number;
  balanceEnd: number | null; // Restschuld zum Jahresende, null = keine Darlehen erfasst
};

export type YieldYear = YieldInputYear & {
  nkBalance: number; // Umlagen − umlagefähige Kosten (Durchlauf, sollte gegen 0 gehen)
  noi: number; // Reinertrag: Kaltmiete − nicht umlagefähige Kosten
  cashflow: number; // nach Zins und Tilgung, inkl. NK-Saldo
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function yieldYear(y: YieldInputYear): YieldYear {
  const nkBalance = r2(y.umlagen - y.costsAllocable);
  const noi = r2(y.rentCold - y.costsOther);
  return { ...y, nkBalance, noi, cashflow: r2(noi + nkBalance - y.interest - y.principal) };
}

export type YieldKpis = {
  investment: number | null; // Kaufpreis + Nebenkosten
  equity: number | null; // Investition − Darlehen
  gross: number | null; // Bruttomietrendite % = Soll-Jahreskaltmiete / Kaufpreis
  net: number | null; // Nettomietrendite % = Reinertrag / Investition
  roe: number | null; // Eigenkapitalrendite % = (Reinertrag − Zins) / Eigenkapital
  factor: number | null; // Kaufpreisfaktor = Kaufpreis / Soll-Jahreskaltmiete
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 10000) / 100 : null);

export function yieldKpis(o: {
  purchasePrice: number | null;
  purchaseCosts: number | null;
  loanTotal: number;
  annualRentPlanned: number;
  year: YieldYear | null;
}): YieldKpis {
  const price = o.purchasePrice ?? 0;
  const investment = price > 0 ? price + (o.purchaseCosts ?? 0) : null;
  const equity = investment != null ? investment - o.loanTotal : null;
  return {
    investment,
    equity,
    gross: price > 0 ? pct(o.annualRentPlanned, price) : null,
    net: investment != null && o.year ? pct(o.year.noi, investment) : null,
    roe: equity != null && equity > 0 && o.year ? pct(o.year.noi - o.year.interest, equity) : null,
    factor: price > 0 && o.annualRentPlanned > 0 ? Math.round((price / o.annualRentPlanned) * 10) / 10 : null,
  };
}
