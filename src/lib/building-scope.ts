import { prisma } from "@/lib/prisma";

// Gebäude einer Kostenposition bzw. eines Haupt-/Allgemeinzählers: muss zum selben Objekt und
// Mandanten gehören, sonst könnten Kosten auf Einheiten eines fremden Objekts zeigen.

export const BUILDING_NOT_FOUND = "Gebäude nicht gefunden (muss zum Objekt gehören)";
export const BUILDING_ONLY_PROPERTY_METER = "Ein Gebäude lässt sich nur Zählern am Objekt zuordnen; Zähler einer Einheit gehören zu deren Gebäude";

export const BUILDING_ONLY_WITHOUT_UNIT = "Ein Gebäude nur ohne Wohnung angeben; mit Wohnung gilt deren Gebäude";

export const BUILDING_NOT_FOR_WEG = "Bei WEG-Objekten grenzt die Untergemeinschaft (Kreis) die Einheiten ab, nicht das Gebäude";

/** Gebäude einer Kostenposition: Fehlertext oder null. Bei WEG gibt es dafür die Untergemeinschaft. */
export async function costBuildingError(tenantId: string, propertyId: string | null | undefined, buildingId: string | null | undefined) {
  if (!buildingId) return null;
  const prop = propertyId ? await prisma.property.findFirst({ where: { id: propertyId, tenantId }, select: { management: true } }) : null;
  if (prop?.management === "WEG") return BUILDING_NOT_FOR_WEG;
  return (await buildingInProperty(tenantId, propertyId, buildingId)) ? null : BUILDING_NOT_FOUND;
}

/**
 * Gebäude an Vertrag, Wartung, Ticket, Dokument, Termin oder Notiz: braucht ein Objekt und muss zu ihm
 * gehören (auch bei WEG). Fehlertext oder null.
 */
export async function recordBuildingError(tenantId: string, propertyId: string | null | undefined, buildingId: string | null | undefined) {
  if (!buildingId) return null;
  return (await buildingInProperty(tenantId, propertyId, buildingId)) ? null : BUILDING_NOT_FOUND;
}

/** true, wenn kein Gebäude angegeben ist oder es zu diesem Objekt des Mandanten gehört. */
export async function buildingInProperty(tenantId: string, propertyId: string | null | undefined, buildingId: string | null | undefined) {
  if (!buildingId) return true;
  if (!propertyId) return false;
  return !!(await prisma.building.findFirst({ where: { id: buildingId, tenantId, propertyId }, select: { id: true } }));
}
