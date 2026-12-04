import { prisma } from "@/lib/prisma";

type Share = { unitId: string; value: number };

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
  if (raw.length === 0) return { error: "Festanteil: mindestens eine Einheit angeben" };
  return { shares: raw };
}
