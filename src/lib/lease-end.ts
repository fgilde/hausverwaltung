import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const END_BEFORE_START = "Vertragsende liegt vor dem Vertragsbeginn";

export const endBeforeStart = (start: Date, end: Date | null | undefined) => !!end && end < start;

const openStepsAfter = (tenantId: string, leaseId: string, end: Date): Prisma.RentAdjustmentWhereInput => ({
  tenantId, leaseId, applied: false, effectiveDate: { gt: end }, emailId: null, letterId: null,
});

/** Wie viele offene Mietanpassungen dropStepsAfterEnd bei diesem Vertragsende löschen würde. */
export function countStepsAfterEnd(tenantId: string, leaseId: string, end: Date): Promise<number> {
  return prisma.rentAdjustment.count({ where: openStepsAfter(tenantId, leaseId, end) });
}

/**
 * Vertrag endet (z. B. Mieterwechsel): noch nicht angewandte Mietanpassungen nach dem Vertragsende
 * löschen (Staffel-, Index- und freie Stufen, nicht verschickte Mieterhöhungen). Verschickte Verlangen
 * bleiben als Nachweis. Liefert die Anzahl gelöschter Anpassungen.
 */
export async function dropStepsAfterEnd(tenantId: string, leaseId: string): Promise<number> {
  const lease = await prisma.lease.findFirst({ where: { id: leaseId, tenantId }, select: { endDate: true } });
  if (!lease?.endDate) return 0;
  const { count } = await prisma.rentAdjustment.deleteMany({ where: openStepsAfter(tenantId, leaseId, lease.endDate) });
  return count;
}

/** Anpassung fällt in die Vertragslaufzeit: Staffelstufen u. a. nach dem Vertragsende gelten nicht mehr. */
export function withinLease(effectiveDate: Date, endDate: Date | null | undefined): boolean {
  return !endDate || effectiveDate <= endDate;
}

/** Andere Verträge derselben Einheit, deren Laufzeit sich mit dem Zeitraum überschneidet (Endtag zählt mit). */
export function overlappingLeases(tenantId: string, unitId: string, start: Date, end: Date | null | undefined, exceptId?: string) {
  return prisma.lease.findMany({
    where: {
      tenantId, unitId,
      ...(exceptId ? { id: { not: exceptId } } : {}),
      ...(end ? { startDate: { lte: end } } : {}),
      OR: [{ endDate: null }, { endDate: { gte: start } }],
    },
    orderBy: { startDate: "asc" },
    select: { id: true, startDate: true, endDate: true, renters: { select: { person: { select: { firstName: true, lastName: true } } } } },
  });
}
