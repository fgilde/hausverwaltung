import { prisma } from "@/lib/prisma";

// Einzelbuchungen (#204): Hat eine Kostenposition Buchungen, ist ihr Betrag deren Summe.

/** Summe und Anzahl der Buchungen einer Kostenposition. */
export async function bookingTotal(tenantId: string, costEntryId: string) {
  const agg = await prisma.costBooking.aggregate({ where: { tenantId, costEntryId }, _sum: { amount: true }, _count: true });
  return { count: agg._count, sum: Number(agg._sum.amount ?? 0) };
}

/** Betrag der Kostenposition auf die Summe ihrer Buchungen setzen; ohne Buchungen bleibt er unverändert. */
export async function syncCostAmount(tenantId: string, costEntryId: string) {
  const t = await bookingTotal(tenantId, costEntryId);
  if (t.count) await prisma.costEntry.updateMany({ where: { id: costEntryId, tenantId }, data: { amount: t.sum } });
  return t;
}
