"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { money } from "@/lib/format";
import { BRAKE_EXEMPTIONS, exceedsCap, lettingOptions } from "@/lib/new-letting";

/** Assistent Neuvermietung: Mietpreisbremse und Ausnahme wählen, Vorschlag übernehmen oder eigenen Betrag eingeben. */
export function NewRentPicker({
  area,
  prevRent,
  perM2,
  initial,
  locale,
  currency,
}: {
  area: number;
  prevRent: number | null;
  perM2: { low: number; mid: number; high: number } | null;
  initial: { rent: number | null; brake: boolean; exempt: string | null };
  locale: string;
  currency: string;
}) {
  const t = useTranslations("tenantChange.rent");
  const [brake, setBrake] = useState(initial.brake);
  const [exempt, setExempt] = useState(initial.exempt ?? "");
  const [rent, setRent] = useState(initial.rent != null ? String(initial.rent) : "");
  const m = (x: number) => money(x, locale, currency);
  const o = lettingOptions({
    area,
    prevRent,
    perM2,
    brake,
    exemption: brake && exempt ? (exempt as (typeof BRAKE_EXEMPTIONS)[number]) : null,
  });
  const value = Number(rent.replace(",", "."));
  const valid = rent.trim() !== "" && Number.isFinite(value) && value > 0;
  const choices = [
    o.prev != null ? { key: "prev", label: t("prev"), amount: o.prev } : null,
    o.span ? { key: "mid", label: t("mid"), amount: o.span.mid } : null,
    o.span ? { key: "high", label: t("high"), amount: o.span.high } : null,
    o.cap != null ? { key: "cap", label: o.capFromPrev ? t("capPrev") : t("cap"), amount: o.cap } : null,
  ].filter((c): c is { key: string; label: string; amount: number } => !!c);

  return (
    <div className="space-y-4">
      <input type="hidden" name="newRentBrake" value={brake ? "1" : "0"} />
      <input type="hidden" name="newRentExempt" value={brake ? exempt : ""} />
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="nr-brake">{t("brake")}</Label>
          <select
            id="nr-brake"
            data-testid="nr-brake"
            className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
            value={brake ? "1" : "0"}
            onChange={(e) => setBrake(e.target.value === "1")}
          >
            <option value="1">{t("yes")}</option>
            <option value="0">{t("no")}</option>
          </select>
        </div>
        {brake && (
          <div className="space-y-2">
            <Label htmlFor="nr-exempt">{t("exemption")}</Label>
            <select
              id="nr-exempt"
              data-testid="nr-exempt"
              className="h-9 w-full rounded-md border bg-transparent px-2 text-sm"
              value={exempt}
              onChange={(e) => setExempt(e.target.value)}
            >
              <option value="">{t("exempt.NONE")}</option>
              {BRAKE_EXEMPTIONS.map((x) => (
                <option key={x} value={x}>
                  {t(`exempt.${x}`)}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm" data-testid="nr-facts">
        <dt className="text-muted-foreground">{t("prev")}</dt>
        <dd>{o.prev != null ? `${m(o.prev)} · ${m(o.prev / area)}/m²` : "–"}</dd>
        <dt className="text-muted-foreground">{t("span")}</dt>
        <dd>{o.span ? `${m(o.span.low)} – ${m(o.span.high)} · Ø ${m(o.span.mid)}` : t("noField")}</dd>
        {brake && !exempt && (
          <>
            <dt className="text-muted-foreground">{t("cap")}</dt>
            <dd>{o.cap != null ? m(o.cap) : t("capUnknown")}</dd>
          </>
        )}
      </dl>

      <div className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <Button
            key={c.key}
            type="button"
            size="sm"
            variant="outline"
            data-testid={`nr-choice-${c.key}`}
            onClick={() => setRent(c.amount.toFixed(2))}
          >
            {c.label}: {m(c.amount)}
          </Button>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="nr-rent">{t("rent")}</Label>
        <Input
          id="nr-rent"
          name="newRentCold"
          type="number"
          step="0.01"
          min="0"
          value={rent}
          onChange={(e) => setRent(e.target.value)}
        />
        {valid && <p className="text-sm text-muted-foreground">{m(value / area)}/m²</p>}
        {valid && exceedsCap(value, o) && (
          <p className="text-sm text-destructive" data-testid="nr-over">
            {t("overCap", { cap: m(o.cap!) })}
          </p>
        )}
      </div>
    </div>
  );
}
