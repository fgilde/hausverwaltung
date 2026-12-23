import { prisma } from "@/lib/prisma";
import { amountDeviation, deviates, findRule } from "@/lib/expense-rules";
import { billingYearOf } from "@/lib/billing-period";
import { accountChoice, parseKey } from "@/lib/cost-account";
import { splitFits } from "@/lib/cost-split";
import { prepareCostLines } from "@/server/cost-lines";
import { resolveAccountDefault } from "@/server/cost-types";

export type RuleRun = { applied: number; deviations: number };

/**
 * Wiederkehrende Ausgaben (Issue 03) auf Bankausgänge anwenden, die noch keiner Regel zugeordnet sind:
 * Zahlung mit der Regel (und ihrem Vertrag) verknüpfen; bei endgültigen Kosten zusätzlich eine
 * Kostenposition im Abrechnungsjahr des Objekts. Schlüssel, Umlagefähigkeit und § 35a kommen bei
 * `keyFromAccount` aus Kontenplan bzw. Objekt. Weicht der Betrag über die Toleranz ab, bleibt die
 * Zahlung zur Prüfung im Assistenten (expectedAmount gesetzt), sonst gilt sie als automatisch übernommen.
 * Aufgeteilte Regeln buchen nur bei genau passendem Betrag; sonst bleibt der Umsatz mit Hinweis offen.
 * Schon gebuchte Umsätze (auch über Einzelbuchungen), Umbuchungen und Gesellschafter bleiben unberührt.
 * `since`: nur Zahlungen, die ab diesem Zeitpunkt angelegt wurden (Import/Sync), sonst alle.
 */
export async function applyExpenseRules(tenantId: string, since?: Date): Promise<number> {
  return (await applyExpenseRulesDetailed(tenantId, since)).applied;
}

export async function applyExpenseRulesDetailed(tenantId: string, since?: Date): Promise<RuleRun> {
  const rules = await prisma.expenseRule.findMany({ where: { tenantId, active: true }, include: { property: { select: { billingStartMonth: true } }, parts: { orderBy: { position: "asc" } } } });
  if (!rules.length) return { applied: 0, deviations: 0 };
  const payments = await prisma.payment.findMany({
    where: {
      tenantId, direction: "AUSGANG", expenseRuleId: null, costEntry: null, chargeId: null, costBookings: { none: {} }, partnerEntry: null, transferAccountId: null,
      measureCosts: { none: {} }, splitFromId: null, splits: { none: {} }, ...(since ? { createdAt: { gte: since } } : {}),
    },
    select: { id: true, date: true, amount: true, direction: true, reference: true, counterparty: true, counterpartyIban: true, reviewedAt: true },
  });
  // Über die Historie (ohne `since`): festgeschriebene Abrechnungsjahre bleiben unberührt.
  const closed = since ? new Set<string>() : new Set((await prisma.statementRun.findMany({ where: { tenantId }, select: { propertyId: true, year: true } })).map((r) => `${r.propertyId}|${r.year}`));
  const defaults = new Map<string, Awaited<ReturnType<typeof resolveAccountDefault>>>();
  let applied = 0;
  let deviations = 0;
  for (const p of payments) {
    const amount = Number(p.amount);
    const rule = findRule(rules, { ...p, amount });
    if (!rule) continue;
    const year = billingYearOf(p.date, rule.property.billingStartMonth);
    if (closed.has(`${rule.propertyId}|${year}`)) continue;
    const dev = amountDeviation(rule, amount);
    const off = deviates(rule, amount);
    const day = p.date.toISOString().slice(0, 10);
    if (rule.parts.length > 1 && !splitFits(amount, rule.parts.map((x) => Number(x.amount)))) {
      // Aufteilung geht nicht auf: nicht buchen, nur auf den abweichenden Betrag hinweisen
      if (p.reviewedAt) continue;
      await prisma.payment.update({ where: { id: p.id }, data: { expectedAmount: rule.expectedAmount } });
      deviations++;
      continue;
    }
    if (rule.parts.length) {
      const one = rule.parts.length === 1;
      const book = await prepareCostLines(
        tenantId, p,
        rule.parts.map((x) => ({ propertyId: rule.propertyId, costType: x.costType, accountId: x.accountId, unitId: x.unitId, amount: one ? amount : Number(x.amount) })),
        `${rule.name} · ${day}`,
      );
      await prisma.$transaction(async (tx) => {
        await tx.payment.update({
          where: { id: p.id },
          data: { expenseRuleId: rule.id, contractId: rule.contractId, ...(p.reviewedAt ? {} : { autoAssigned: true, expectedAmount: one && off ? rule.expectedAmount : null }) },
        });
        await book(tx);
      });
      applied++;
      if (one && off && !p.reviewedAt) deviations++;
      continue;
    }
    const choice = accountChoice({ accountId: rule.accountId, type: rule.costType });
    const ck = `${rule.propertyId}|${choice}`;
    if (!defaults.has(ck)) defaults.set(ck, await resolveAccountDefault(tenantId, rule.propertyId, choice));
    const d = defaults.get(ck);
    const k1 = rule.keyFromAccount ? parseKey(d?.method ?? "") : null;
    const k2 = rule.keyFromAccount ? parseKey(d?.method2 ?? "") : null;
    const keys = rule.keyFromAccount
      ? {
          method: (k1?.method ?? "AREA") as typeof rule.method, keyId: k1?.keyId ?? null,
          method2: (k2?.method ?? null) as typeof rule.method2, key2Id: k2?.keyId ?? null, share1Pct: k2 ? Number(d?.share1Pct ?? 50) : null,
          umlagefaehig: d?.umlagefaehig != null ? d.umlagefaehig === "true" : rule.umlagefaehig,
        }
      : { method: rule.method, keyId: rule.keyId, method2: rule.method2, key2Id: rule.key2Id, share1Pct: rule.share1Pct, umlagefaehig: rule.umlagefaehig };
    const pct = d?.s35aKind ? Number(d.s35aPct ?? 100) : null;
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: p.id },
        data: {
          expenseRuleId: rule.id,
          contractId: rule.contractId,
          // nur noch nicht geprüfte Umsätze gelten als automatisch übernommen
          ...(p.reviewedAt ? {} : { autoAssigned: true, expectedAmount: off ? rule.expectedAmount : null }),
        },
      });
      if (rule.provisional) return;
      // Von Hand erfasste Kostenposition gleicher Art und Höhe ohne Zahlung: übernehmen statt doppelt anlegen
      const manual = await tx.costEntry.findFirst({ where: { tenantId, propertyId: rule.propertyId, year, type: rule.costType, amount, paymentId: null }, select: { id: true } });
      if (manual) await tx.costEntry.update({ where: { id: manual.id }, data: { paymentId: p.id } });
      else
        await tx.costEntry.create({
          data: {
            tenantId, propertyId: rule.propertyId, year, type: rule.costType, accountId: rule.accountId, amount,
            ...keys,
            ...(d?.s35aKind ? { s35aKind: d.s35aKind as "DIENSTLEISTUNG" | "HANDWERKER", s35aAmount: pct != null && pct < 100 ? Math.round(amount * pct) / 100 : null } : {}),
            paymentId: p.id,
            note: `${rule.name} · ${day}${off && dev != null ? ` · ${dev > 0 ? "+" : ""}${dev} % ggü. erwartet` : ""}`,
          },
        });
    });
    applied++;
    if (off && !p.reviewedAt) deviations++;
  }
  return { applied, deviations };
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
