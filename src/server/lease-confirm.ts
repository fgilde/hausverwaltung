import "server-only";
import { getLocale, getTranslations } from "next-intl/server";
import { getDateLocale } from "@/lib/date-locale";
import { date } from "@/lib/format";
import { overlappingLeases } from "@/lib/lease-end";

/**
 * Rückfragen vor dem Speichern eines Mietvertrags: überschneidende Verträge derselben Einheit und
 * wegfallende Mietstufen. Liefert den Text zum Bestätigen oder null. Der Dialog schickt genau diesen
 * Text als `confirm` zurück; ändern sich die Angaben danach, passt er nicht mehr und es wird neu gefragt.
 */
export async function leaseConfirm(
  tenantId: string,
  fd: FormData,
  q: { overlap?: { unitId: string; start: Date; end: Date | null; exceptId?: string }; steps?: number },
): Promise<string | null> {
  const t = await getTranslations("leases");
  const parts: string[] = [];
  if (q.overlap) {
    const hits = await overlappingLeases(tenantId, q.overlap.unitId, q.overlap.start, q.overlap.end, q.overlap.exceptId);
    const fmt = await getDateLocale(await getLocale());
    for (const l of hits) {
      const names = l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ") || "—";
      const from = date(l.startDate, fmt);
      parts.push(l.endDate ? t("overlapUntil", { names, from, to: date(l.endDate, fmt) }) : t("overlapOpen", { names, from }));
    }
  }
  if (q.steps) parts.push(t("stepsDropped", { count: q.steps }));
  const text = parts.join(" ");
  return text && String(fd.get("confirm") ?? "") !== text ? text : null;
}
