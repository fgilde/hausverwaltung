import { prisma } from "@/lib/prisma";
import { computeAnlageV } from "@/server/tax";
import { loanYear } from "@/lib/loan";
import { rentColdAt } from "@/lib/rent-components";
import { yieldKpis, yieldYear, type YieldYear } from "@/lib/yield";
import { acquisitionTotals, suggestedAfaBasis } from "@/lib/acquisition-costs";

const INTEREST = "SCHULDZINSEN";

/**
 * Rendite eines Objekts: Ist-Werte der letzten Jahre (Einnahmen wie Anlage V, Kosten aus den
 * Kostenpositionen, Zins/Tilgung aus den Darlehen bzw. Kostenart Schuldzinsen) und Kennzahlen.
 * Kennzahlen aus dem letzten abgeschlossenen Jahr, Bruttorendite aus der aktuellen Soll-Kaltmiete.
 */
export async function computePropertyYield(tenantId: string, propertyId: string, now = new Date()) {
  const property = await prisma.property.findFirst({
    where: { id: propertyId, tenantId },
    select: {
      purchasePrice: true, purchaseCosts: true, purchaseDate: true, buildingSharePct: true,
      loans: { orderBy: { startDate: "asc" } },
      // Erwerbsnebenkosten als Einzelposten (ohne Posten gilt das alte Summenfeld)
      acquisitionCosts: { orderBy: [{ date: "asc" }, { createdAt: "asc" }], include: { _count: { select: { documents: true } } } },
      buildings: { select: { units: { select: { leases: { select: { rentCold: true, startDate: true, endDate: true, adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } } } } } } } },
    },
  });
  if (!property) return null;

  const leases = property.buildings.flatMap((b) => b.units.flatMap((u) => u.leases));
  const annualRentPlanned =
    Math.round(
      leases
        .filter((l) => l.startDate <= now && (!l.endDate || l.endDate >= now))
        .reduce((s, l) => s + rentColdAt(l.rentCold, l.adjustments, now) * 12, 0) * 100,
    ) / 100;

  const current = now.getUTCFullYear();
  const firstYear = Math.max(property.purchaseDate?.getUTCFullYear() ?? current - 3, current - 4);
  const yearList = Array.from({ length: current - firstYear + 1 }, (_, i) => firstYear + i);

  const costs = await prisma.costEntry.findMany({
    where: { tenantId, propertyId, year: { in: yearList } },
    select: { year: true, type: true, amount: true, umlagefaehig: true },
  });

  const years: YieldYear[] = [];
  for (const year of yearList) {
    const av = await computeAnlageV(tenantId, propertyId, year);
    const inc = (k: string) => av?.income.find((r) => r.key === k)?.amount ?? 0;
    const yc = costs.filter((c) => c.year === year);
    const sum = (f: (c: (typeof yc)[number]) => boolean) => yc.filter(f).reduce((s, c) => s + Number(c.amount), 0);
    const loanYears = property.loans.map((l) => loanYear(l, year));
    const hasLoans = property.loans.length > 0;
    years.push(
      yieldYear({
        year,
        rentCold: inc("rentResidential") + inc("rentOther"),
        umlagen: inc("umlagen"),
        costsAllocable: sum((c) => c.umlagefaehig && c.type !== INTEREST),
        costsOther: sum((c) => !c.umlagefaehig && c.type !== INTEREST),
        interest: hasLoans ? loanYears.reduce((s, y) => s + y.interest, 0) : sum((c) => c.type === INTEREST),
        principal: loanYears.reduce((s, y) => s + y.principal, 0),
        balanceEnd: hasLoans ? loanYears.reduce((s, y) => s + y.balanceEnd, 0) : null,
      }),
    );
  }

  const basis = years.find((y) => y.year === current - 1) ?? years.at(-1) ?? null;
  const price = property.purchasePrice != null ? Number(property.purchasePrice) : null;
  const acquisition = acquisitionTotals(property.acquisitionCosts, property.purchaseCosts != null ? Number(property.purchaseCosts) : null);
  const afaSuggestion = suggestedAfaBasis(price, acquisition.capitalized, property.buildingSharePct != null ? Number(property.buildingSharePct) : null);
  const kpis = yieldKpis({
    purchasePrice: price,
    purchaseCosts: acquisition.total,
    loanTotal: property.loans.reduce((s, l) => s + Number(l.amount), 0),
    annualRentPlanned,
    year: basis,
  });
  return { property, loans: property.loans, years, kpis, basisYear: basis?.year ?? null, annualRentPlanned, acquisition, afaSuggestion };
}
