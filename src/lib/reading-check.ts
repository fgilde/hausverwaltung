import { prisma } from "@/lib/prisma";
import { date as fmt } from "@/lib/format";

const DAY = 86_400_000;

/** Passt eine Ablesung zu den vorhandenen? error = nicht speichern, confirm = nur auf Nachfrage (z. B. Zähler übergelaufen). */
export async function readingProblem(tenantId: string, meterId: string, date: Date, value: number, exceptId?: string, now = new Date()): Promise<{ error: string } | { confirm: string } | null> {
  if (date.getTime() > now.getTime() + DAY) return { error: "Das Ablesedatum liegt in der Zukunft" };
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const where = { tenantId, meterId, ...(exceptId ? { id: { not: exceptId } } : {}) };
  const select = { date: true, value: true } as const;
  const [same, before, after] = await Promise.all([
    prisma.meterReading.findFirst({ where: { ...where, date: { gte: day, lt: new Date(+day + DAY) } }, select }),
    prisma.meterReading.findFirst({ where: { ...where, date: { lt: day } }, orderBy: { date: "desc" }, select }),
    prisma.meterReading.findFirst({ where: { ...where, date: { gte: new Date(+day + DAY) } }, orderBy: { date: "asc" }, select }),
  ]);
  const at = (r: { date: Date; value: unknown }) => `${Number(r.value).toLocaleString("de-DE", { maximumFractionDigits: 4 })} am ${fmt(r.date)}`;
  if (same) return { error: `Für diesen Tag gibt es schon einen Stand (${at(same)})` };
  if (before && Number(before.value) > value) return { confirm: `Der Stand ist niedriger als der vorige (${at(before)})` };
  if (after && Number(after.value) < value) return { confirm: `Der Stand ist höher als der nächste (${at(after)})` };
  return null;
}
