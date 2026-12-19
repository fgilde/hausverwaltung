import { prisma } from "@/lib/prisma";

export type MeterExchange = { date: Date; finalValue: number; serialNo: string; initialValue: number };

/**
 * Zählerwechsel (#141): Endstand am alten Zähler ablesen und ihn ausbauen, neuen Zähler gleicher
 * Art an derselben Einheit (bzw. am Objekt) mit Anfangsstand einbauen und verknüpfen. Die Abrechnung zählt beide
 * Teile zusammen (meterConsumption). Fehler als Text für Dialog bzw. API.
 */
export async function exchangeMeter(tenantId: string, meterId: string, e: MeterExchange): Promise<{ error: string } | { id: string }> {
  if (!e.serialNo.trim()) return { error: "Zählernummer des neuen Zählers fehlt" };
  if (![e.finalValue, e.initialValue].every((v) => Number.isFinite(v) && v >= 0)) return { error: "Ungültiger Zählerstand" };
  if (Number.isNaN(e.date.getTime())) return { error: "Ungültiges Datum" };
  const old = await prisma.meter.findFirst({ where: { id: meterId, tenantId }, select: { id: true, unitId: true, propertyId: true, buildingId: true, type: true, removedAt: true, location: true, tags: true } });
  if (!old) return { error: "Zähler nicht gefunden" };
  if (old.removedAt) return { error: "Zähler ist schon ausgebaut" };
  const created = await prisma.$transaction(async (tx) => {
    await tx.meterReading.create({ data: { tenantId, meterId: old.id, date: e.date, value: e.finalValue, reason: "ZAEHLERTAUSCH" } });
    await tx.meter.update({ where: { id: old.id }, data: { removedAt: e.date } });
    return tx.meter.create({
      data: {
        // Einbauort und Schlagworte gehen auf den neuen Zähler über (#162)
        tenantId, unitId: old.unitId, propertyId: old.propertyId, buildingId: old.buildingId, type: old.type, location: old.location, tags: old.tags,
        serialNo: e.serialNo.trim(), installedAt: e.date, replacesId: old.id,
        readings: { create: { tenantId, date: e.date, value: e.initialValue, reason: "ZAEHLERTAUSCH" } },
      },
      select: { id: true },
    });
  });
  return { id: created.id };
}
