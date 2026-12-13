import { prisma } from "@/lib/prisma";
import { amountDeviation, findRule } from "@/lib/expense-rules";

/**
 * Wiederkehrende Ausgaben (Issue 03) auf Bankausgänge anwenden, die noch keiner Regel zugeordnet sind:
 * Zahlung mit der Regel verknüpfen; bei endgültigen Kosten zusätzlich eine Kostenposition des Objekts
 * (Jahr = Zahlungsjahr) mit Verweis auf die Zahlung. Abschläge bleiben ohne Kostenposition.
 * `since`: nur Zahlungen, die ab diesem Zeitpunkt angelegt wurden (Import/Sync), sonst alle.
 */
export async function applyExpenseRules(tenantId: string, since?: Date): Promise<number> {
  const rules = await prisma.expenseRule.findMany({ where: { tenantId, active: true } });
  if (!rules.length) return 0;
  const payments = await prisma.payment.findMany({
    where: { tenantId, direction: "AUSGANG", expenseRuleId: null, costEntry: null, chargeId: null, ...(since ? { createdAt: { gte: since } } : {}) },
    select: { id: true, date: true, amount: true, direction: true, reference: true, counterparty: true, counterpartyIban: true },
  });
  let n = 0;
  for (const p of payments) {
    const amount = Number(p.amount);
    const rule = findRule(rules, { ...p, amount });
    if (!rule) continue;
    const dev = amountDeviation(rule, amount);
    const day = p.date.toISOString().slice(0, 10);
    await prisma.$transaction([
      prisma.payment.update({ where: { id: p.id }, data: { expenseRuleId: rule.id } }),
      ...(rule.provisional
        ? []
        : [
            prisma.costEntry.create({
              data: {
                tenantId, propertyId: rule.propertyId, year: p.date.getUTCFullYear(), type: rule.costType, accountId: rule.accountId, amount,
                method: rule.method, umlagefaehig: rule.umlagefaehig, paymentId: p.id,
                note: `${rule.name} · ${day}${dev != null && Math.abs(dev) >= 10 ? ` · ${dev > 0 ? "+" : ""}${dev} % ggü. erwartet` : ""}`,
              },
            }),
          ]),
    ]);
    n++;
  }
  return n;
}

/** Je Regel: Zahlungen und Summe eines Jahres (für die Übersicht und die Jahresrechnung von Abschlägen). */
export async function expenseRuleStats(tenantId: string, year: number) {
  const rows = await prisma.payment.groupBy({
    by: ["expenseRuleId"],
    where: { tenantId, expenseRuleId: { not: null }, date: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } },
    _sum: { amount: true },
    _count: true,
  });
  return new Map(rows.map((r) => [r.expenseRuleId!, { count: r._count, sum: Number(r._sum.amount ?? 0) }]));
}
