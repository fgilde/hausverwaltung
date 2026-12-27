import "server-only";
import { prisma } from "@/lib/prisma";
import { assignPayment } from "@/lib/payment-edit";

const MINUTE = 60_000;

/**
 * Zuordnung eines Umsatzes vollständig lösen: danach ist er wieder offen. Was der Assistent dabei angelegt hat
 * (Kostenposition, Regel, Gegenbuchung, Sollstellung), wird entfernt; von Hand Angelegtes wird nur gelöst.
 */
export async function unassignPayment(tenantId: string, id: string): Promise<{ error: string } | { ok: true }> {
  const p = await prisma.payment.findFirst({
    where: { id, tenantId, splitFromId: null },
    include: {
      costEntry: { include: { _count: { select: { bookings: true, documents: true } } } },
      expenseRule: { select: { id: true, name: true, createdAt: true, _count: { select: { payments: true } } } },
      splits: { select: { chargeId: true, statementCredit: { select: { id: true } } } },
      statementCredit: { select: { id: true } }, measureCost: { select: { id: true } }, partnerEntry: { select: { id: true, costEntryId: true } },
      _count: { select: { costBookings: true } },
    },
  });
  if (!p) return { error: "Buchung nicht gefunden" };
  if (p.statementCredit || p.splits.some((s) => s.statementCredit)) return { error: "Die Buchung gehört zu einem ausgezahlten Guthaben einer Abrechnung" };
  if (p.partnerEntry?.costEntryId) return { error: "Zur Buchung gehört eine Auslage des Gesellschafters" };
  // im selben Zug wie die Prüfung entstanden = vom Assistenten angelegt
  const fresh = (d: Date) => !!p.reviewedAt && Math.abs(+d - +p.reviewedAt) < MINUTE;
  const chargeIds = [p.chargeId, ...p.splits.map((s) => s.chargeId)].filter((x): x is string => !!x);
  if (chargeIds.length || p.splits.length) {
    const r = await assignPayment(tenantId, id, []);
    if ("error" in r) return r;
  }
  await prisma.$transaction(async (tx) => {
    const c = p.costEntry;
    if (c) {
      const byRule = p.expenseRule && c.note?.startsWith(`${p.expenseRule.name} · ${p.date.toISOString().slice(0, 10)}`);
      if ((fresh(c.createdAt) || byRule) && c._count.bookings === 0 && c._count.documents === 0) await tx.costEntry.delete({ where: { id: c.id } });
      else await tx.costEntry.update({ where: { id: c.id }, data: { paymentId: null } });
    }
    if (p.measureCost) await tx.measureCost.delete({ where: { id: p.measureCost.id } });
    if (p.partnerEntry) await tx.partnerEntry.delete({ where: { id: p.partnerEntry.id } });
    if (p.transferAccountId) {
      const mirror = await tx.payment.findFirst({
        where: {
          tenantId, accountId: p.transferAccountId, transferAccountId: p.accountId, amount: p.amount, direction: p.direction === "EINGANG" ? "AUSGANG" : "EINGANG",
          date: { gte: new Date(+p.date - 5 * 864e5), lte: new Date(+p.date + 5 * 864e5) },
        },
        select: { id: true, externalId: true, note: true, createdAt: true },
      });
      if (mirror && !mirror.externalId && mirror.note === "Umbuchung" && fresh(mirror.createdAt)) await tx.payment.delete({ where: { id: mirror.id } });
      else if (mirror) await tx.payment.update({ where: { id: mirror.id }, data: { transferAccountId: null, reviewedAt: null } });
    }
    await tx.payment.update({
      where: { id }, data: { reviewedAt: null, skippedAt: null, autoAssigned: false, expectedAmount: null, transferAccountId: null, expenseRuleId: null, contractId: null },
    });
    if (p.expenseRule && fresh(p.expenseRule.createdAt) && p.expenseRule._count.payments === 1) await tx.expenseRule.delete({ where: { id: p.expenseRule.id } });
    // beim Buchen erzeugte Sollstellungen des Monats, auf denen sonst nichts liegt
    if (p.reviewedAt && chargeIds.length) {
      const own = await tx.charge.findMany({ where: { tenantId, id: { in: chargeIds } }, select: { leaseId: true, period: true, createdAt: true } });
      for (const c of own.filter((x) => x.leaseId && fresh(x.createdAt)))
        await tx.charge.deleteMany({
          where: { tenantId, leaseId: c.leaseId, period: c.period, createdAt: { gte: new Date(+p.reviewedAt - MINUTE), lte: new Date(+p.reviewedAt + MINUTE) }, payments: { none: {} }, dunnings: { none: {} } },
        });
    }
  });
  return { ok: true };
}
