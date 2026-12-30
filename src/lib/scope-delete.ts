import { prisma } from "@/lib/prisma";

/** Kostenpositionen nur eines Gebäudes würden nach dessen Löschen aufs ganze Objekt umgelegt. */
export const BUILDING_HAS_COSTS = "Zum Gebäude gehören noch Kostenpositionen; diese zuerst löschen oder umhängen";
export const buildingHasCosts = async (tenantId: string, buildingId: string) => (await prisma.costEntry.count({ where: { tenantId, buildingId } })) > 0;

/** Regeln für einzelne Einheiten anhalten, bevor diese gelöscht werden: ohne Einheit gälten sie fürs ganze Haus. */
export async function pauseUnitRules(tenantId: string, unit: { id: string } | { buildingId: string }) {
  await prisma.expenseRule.updateMany({ where: { tenantId, parts: { some: { unit } } }, data: { active: false } });
}

/** Gibt es die Bezeichnung im Gebäude schon (ohne Groß-/Kleinschreibung)? */
export const unitLabelTaken = async (tenantId: string, buildingId: string, label: string, exceptId?: string) =>
  (await prisma.unit.count({ where: { tenantId, buildingId, label: { equals: label.trim(), mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) } })) > 0;
