import { prisma } from "@/lib/prisma";

/** Einheiten einer Untergemeinschaft setzen (#42, #134): genannte zuordnen (ggf. aus anderer UG), übrige lösen. */
export async function assignSubcommunityUnits(tenantId: string, propertyId: string, subcommunityId: string, unitIds: string[]) {
  const scope = { tenantId, building: { propertyId } };
  await prisma.$transaction([
    prisma.unit.updateMany({ where: { ...scope, subcommunityId, id: { notIn: unitIds } }, data: { subcommunityId: null } }),
    prisma.unit.updateMany({ where: { ...scope, id: { in: unitIds } }, data: { subcommunityId } }),
  ]);
}
