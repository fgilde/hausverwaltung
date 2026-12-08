import { getTranslations } from "next-intl/server";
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
  const date = until.toISOString().slice(0, 10);
  return status === "expired" ? (
    <Badge variant="destructive">{t("calibrationExpired", { date })}</Badge>
  ) : (
    <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
      {t("calibrationSoon", { date })}
    </Badge>
  );
}
