"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MonthlyBars } from "@/components/dashboard-charts";
import type { Currency } from "@/lib/currency";
import { cn } from "@/lib/utils";

export const MONTH_MODES = ["assigned", "booked"] as const;
export type MonthMode = (typeof MONTH_MODES)[number];
type Bar = { label: string; soll: number; zahlung: number; href: string };

/** Soll und Zahlung je Monat; Zahlungen nach dem Monat, für den sie sind, oder nach dem Buchungstag. */
export function MonthlyChart({ data, initial, locale, currency }: { data: Record<MonthMode, Bar[]>; initial: MonthMode; locale: string; currency: Currency }) {
  const t = useTranslations("dashboard");
  const [mode, setMode] = useState(initial);
  return (
    <>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">{t("chartCashflow")}</CardTitle>
        <div role="radiogroup" aria-label={t("chartZahlung")} className="flex gap-1 rounded-lg bg-muted p-1">
          {MONTH_MODES.map((m) => (
            <button
              key={m} type="button" role="radio" aria-checked={m === mode} data-testid={`dash-mode-${m}`}
              className={cn("rounded-md px-2 py-1 text-xs text-muted-foreground", m === mode && "bg-background font-medium text-foreground shadow-sm")}
              onClick={() => {
                setMode(m);
                document.cookie = `dashMonthMode=${m}; path=/; max-age=31536000; samesite=lax`;
              }}
            >
              {t(`chartMode.${m}`)}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <MonthlyBars data={data[mode]} locale={locale} currency={currency} labels={{ soll: t("chartSoll"), zahlung: t("chartZahlung") }} />
      </CardContent>
    </>
  );
}
