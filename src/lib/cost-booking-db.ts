import { prisma } from "@/lib/prisma";

// Einzelbuchungen (#204): Hat eine Kostenposition Buchungen, ist ihr Betrag deren Summe.

type Db = Pick<typeof prisma, "costBooking" | "costEntry">;

/** Summe und Anzahl der Buchungen einer Kostenposition. */
export async function bookingTotal(tenantId: string, costEntryId: string, tx: Db = prisma) {
  const agg = await tx.costBooking.aggregate({ where: { tenantId, costEntryId }, _sum: { amount: true }, _count: true });
  return { count: agg._count, sum: Number(agg._sum.amount ?? 0) };
}

/** Betrag der Kostenposition auf die Summe ihrer Buchungen setzen; ohne Buchungen bleibt er unverändert. */
export async function syncCostAmount(tenantId: string, costEntryId: string, tx: Db = prisma) {
  const t = await bookingTotal(tenantId, costEntryId, tx);
  if (t.count) await tx.costEntry.updateMany({ where: { id: costEntryId, tenantId }, data: { amount: t.sum } });
  return t;
}
