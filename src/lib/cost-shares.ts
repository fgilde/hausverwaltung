import { prisma } from "@/lib/prisma";

type Share = { unitId: string; leaseId?: string | null; value: number };

/**
 * Festanteile je Einheit für Schlüssel CUSTOM (#120, #133), geteilt von Oberfläche und REST/MCP.
 * Nur Einheiten des Objekts; bei CUSTOM mindestens eine. Andere Schlüssel haben keine Anteile.
 */
export async function costShares(tenantId: string, propertyId: string, method: string, raw: Share[]): Promise<{ error: string } | { shares: Share[] }> {
  if (raw.some((x) => !Number.isFinite(x.value))) return { error: "Ungültiger Festanteil" };
  if (method !== "CUSTOM") return { shares: [] };
  const valid = new Set(
    (await prisma.unit.findMany({ where: { tenantId, building: { propertyId } }, select: { id: true } })).map((u) => u.id),
  );
  const foreign = raw.find((x) => !valid.has(x.unitId));
  if (foreign) return { error: `Festanteil: Einheit ${foreign.unitId} gehört nicht zum Objekt` };
  // je Mietverhältnis (#326): der Vertrag muss zur Einheit gehören
  const leaseIds = raw.flatMap((x) => (x.leaseId ? [x.leaseId] : []));
  if (leaseIds.length) {
    const leases = new Map((await prisma.lease.findMany({ where: { id: { in: leaseIds }, tenantId }, select: { id: true, unitId: true } })).map((l) => [l.id, l.unitId]));
    const bad = raw.find((x) => x.leaseId && leases.get(x.leaseId) !== x.unitId);
    if (bad) return { error: "Festanteil: Mietverhältnis gehört nicht zur Einheit" };
  }
  if (raw.length === 0) return { error: "Festanteil: mindestens eine Einheit angeben" };
  return { shares: raw };
}
