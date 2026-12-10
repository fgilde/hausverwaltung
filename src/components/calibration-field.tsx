"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calibrationEnd } from "@/lib/calibration";

/**
 * Eichfrist als Datum, wahlweise aus dem Eichjahr auf dem Zähler berechnet (#162): Ende ist der 31.12.
 * des Ablaufjahres (§ 34 MessEV), Gültigkeit je Zählerart als Vorschlag, das Datum bleibt überschreibbar.
 */
export function CalibrationField({ defaultValue }: { defaultValue?: string }) {
  const t = useTranslations("meters");
  const [until, setUntil] = useState(defaultValue ?? "");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="calibrationYear">{t("calibrationYear")}</Label>
        <Input
          id="calibrationYear"
          type="number"
          min={1990}
          max={2100}
          placeholder="2026"
          onChange={(e) => {
            const type = (e.currentTarget.form?.elements.namedItem("type") as HTMLSelectElement | null)?.value ?? "";
            const end = calibrationEnd(type, Number(e.currentTarget.value));
            if (end) setUntil(end);
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="calibratedUntil">{t("calibratedUntil")}</Label>
        <Input id="calibratedUntil" name="calibratedUntil" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
      </div>
    </div>
  );
}
