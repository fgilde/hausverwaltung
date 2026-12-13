"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingPeriodLabel, servicePeriodPresets, type ServicePreset } from "@/lib/billing-period";

/**
 * Leistungszeitraum einer Kostenposition: zwei Datumsfelder plus Schnellauswahl
 * (Abrechnungszeitraum, Kalenderjahr, Halbjahr, Quartal, Monat). Die Daten bleiben frei änderbar.
 */
export function ServicePeriodField({
  year,
  startMonth,
  defaultStart,
  defaultEnd,
}: {
  year: number;
  startMonth: number;
  defaultStart?: string;
  defaultEnd?: string;
}) {
  const t = useTranslations("statements");
  const [start, setStart] = useState(defaultStart ?? "");
  const [end, setEnd] = useState(defaultEnd ?? "");
  const presets = useMemo(() => servicePeriodPresets(year, startMonth), [year, startMonth]);
  const label = (p: ServicePreset) =>
    p.kind === "billing"
      ? t("presetBilling", { label: billingPeriodLabel(p.year, startMonth) })
      : p.kind === "calendar"
        ? t("presetCalendar", { year: p.year })
        : p.kind === "half"
          ? t("presetHalf", { index: p.index, year: p.year })
          : p.kind === "quarter"
            ? t("presetQuarter", { index: p.index, year: p.year })
            : t("presetMonth", { month: String(p.index).padStart(2, "0"), year: p.year });
  const groups: { kind: ServicePreset["kind"][]; title: string }[] = [
    { kind: ["billing", "calendar"], title: t("presetGroupYear") },
    { kind: ["half"], title: t("presetGroupHalf") },
    { kind: ["quarter"], title: t("presetGroupQuarter") },
    { kind: ["month"], title: t("presetGroupMonth") },
  ];
  const selected = presets.findIndex((p) => p.start === start && p.end === end);

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        <Label htmlFor="servicePreset">{t("servicePreset")}</Label>
        <select
          id="servicePreset"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
          value={selected >= 0 ? String(selected) : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "clear") {
              setStart("");
              setEnd("");
              return;
            }
            const p = presets[Number(v)];
            if (p) {
              setStart(p.start);
              setEnd(p.end);
            }
          }}
        >
          <option value="">{selected < 0 && (start || end) ? t("presetCustom") : t("presetNone")}</option>
          {groups.map((g) => (
            <optgroup key={g.title} label={g.title}>
              {presets.map((p, i) =>
                g.kind.includes(p.kind) ? (
                  <option key={i} value={String(i)}>
                    {label(p)}
                  </option>
                ) : null,
              )}
            </optgroup>
          ))}
          {(start || end) && <option value="clear">{t("presetClear")}</option>}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="serviceStart">{t("serviceStart")}</Label>
          <Input id="serviceStart" name="serviceStart" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="serviceEnd">{t("serviceEnd")}</Label>
          <Input id="serviceEnd" name="serviceEnd" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
    </div>
  );
}
