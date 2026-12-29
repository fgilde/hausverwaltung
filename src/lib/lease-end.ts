import { prisma } from "@/lib/prisma";

/**
 * Vertrag endet (z. B. Mieterwechsel): noch nicht angewandte Mietanpassungen nach dem Vertragsende
 * löschen (Staffel-, Index- und freie Stufen, nicht verschickte Mieterhöhungen). Verschickte Verlangen
 * bleiben als Nachweis. Liefert die Anzahl gelöschter Anpassungen.
 */
export async function dropStepsAfterEnd(tenantId: string, leaseId: string): Promise<number> {
  const lease = await prisma.lease.findFirst({ where: { id: leaseId, tenantId }, select: { endDate: true } });
  if (!lease?.endDate) return 0;
  const { count } = await prisma.rentAdjustment.deleteMany({
    where: { tenantId, leaseId, applied: false, effectiveDate: { gt: lease.endDate }, emailId: null, letterId: null },
  });
  return count;
}

/** Anpassung fällt in die Vertragslaufzeit: Staffelstufen u. a. nach dem Vertragsende gelten nicht mehr. */
export function withinLease(effectiveDate: Date, endDate: Date | null | undefined): boolean {
  return !endDate || effectiveDate <= endDate;
}
