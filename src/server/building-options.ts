import "server-only";
import { prisma } from "@/lib/prisma";

export type BuildingOpt = { value: string; label: string };

/**
 * Gebäude für die Auswahl „nur dieses Hauses“: nur Objekte mit mehreren Häusern, beschriftet
 * „Objekt – Gebäude“ (bzw. nur der Name, wenn ein Objekt vorgegeben ist). Kosten: ohne WEG, dort
 * grenzt die Untergemeinschaft ab. Die Zugehörigkeit zum Objekt prüft der Server beim Speichern.
 */
export async function buildingOptions(tenantId: string, opts: { propertyId?: string | null; costs?: boolean } = {}): Promise<BuildingOpt[]> {
  const properties = await prisma.property.findMany({
    where: { tenantId, ...(opts.propertyId ? { id: opts.propertyId } : {}), ...(opts.costs ? { management: { not: "WEG" } } : {}) },
    orderBy: { name: "asc" },
    select: { name: true, buildings: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
  });
  return properties
    .filter((p) => p.buildings.length > 1)
    .flatMap((p) => p.buildings.map((b) => ({ value: b.id, label: opts.propertyId ? b.name : `${p.name} – ${b.name}` })));
}
