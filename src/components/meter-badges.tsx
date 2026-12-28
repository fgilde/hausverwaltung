import { getTranslations, getLocale } from "next-intl/server";
import { date as fmtDate } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Droplet, Flame, Heater, TriangleAlert, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Consumption } from "@/lib/meter-consumption";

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

/** Zählertyp mit Symbol (#324): Strom gelber Blitz, Wasser blauer/roter Tropfen, Gas Flamme, Wärme Heizkörper. */
const TYPE_ICON = {
  STROM: [Zap, "text-yellow-500"],
  GAS: [Flame, "text-amber-500"],
  WASSER_KALT: [Droplet, "text-blue-500"],
  WASSER_WARM: [Droplet, "text-red-500"],
  WAERME: [Heater, "text-red-600"],
} as const;

export async function MeterTypeBadge({ type }: { type: string }) {
  const t = await getTranslations("meterType");
  const [Icon, color] = TYPE_ICON[type as keyof typeof TYPE_ICON] ?? [null, ""];
  return (
    <Badge variant="secondary" className="gap-1">
      {Icon && <Icon className={`size-3.5 ${color}`} aria-hidden />}
      {t(type)}
    </Badge>
  );
}

/** Verbrauch seit der vorigen Ablesung mit Plausibilitätswarnung (#320). */
export async function ConsumptionCell({ c, locale }: { c: Consumption | undefined; locale: string }) {
  if (!c || c.amount === null) return <span className="text-muted-foreground">–</span>;
  const t = await getTranslations("meters");
  const n = (x: number) => x.toLocaleString(locale, { maximumFractionDigits: 4 });
  const warn = c.warning === "none" ? t("plausNone") : c.warning === "negative" ? t("plausNegative") : c.warning === "deviation" ? t("plausDeviation", { pct: `${c.deltaPct! > 0 ? "+" : ""}${c.deltaPct}` }) : null;
  return (
    <span className="inline-flex items-center gap-1" title={warn ?? (c.deltaPct !== null ? t("plausDelta", { pct: `${c.deltaPct > 0 ? "+" : ""}${c.deltaPct}` }) : undefined)}>
      {warn && <TriangleAlert className="size-3.5 text-amber-500" aria-label={warn} data-testid="reading-warning" />}
      {n(c.amount)}
      {c.deltaPct !== null && <span className={`text-xs ${warn ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>({c.deltaPct > 0 ? "+" : ""}{c.deltaPct} %)</span>}
    </span>
  );
}
