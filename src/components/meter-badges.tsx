import { getTranslations, getLocale } from "next-intl/server";
import { date as fmtDate } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";

/** Eichfrist (#145): abgelaufen bzw. läuft in den nächsten 180 Tagen ab. */
export function calibrationStatus(until: Date | null, now = new Date()): "expired" | "soon" | null {
  if (!until) return null;
  if (until < now) return "expired";
  return until.getTime() - now.getTime() <= 180 * 86_400_000 ? "soon" : null;
}

export async function CalibrationBadge({ until }: { until: Date | null }) {
  const status = calibrationStatus(until);
  if (!status || !until) return null;
  const t = await getTranslations("meters");
  const date = fmtDate(until, await getDateLocale(await getLocale())); // wie die übrige Anzeige (#162)
  return status === "expired" ? (
    <Badge variant="destructive">{t("calibrationExpired", { date })}</Badge>
  ) : (
    <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
      {t("calibrationSoon", { date })}
    </Badge>
  );
}
