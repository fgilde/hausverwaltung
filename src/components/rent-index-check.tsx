import { getTranslations } from "next-intl/server";
import { money, date } from "@/lib/format";
import { rentIndexReason } from "@/lib/rent-index";
import type { RentCheck } from "@/server/rent-index";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RentIncreaseDialog } from "@/components/lease-dialogs";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { createRentIndex } from "@/server/actions/rent-index";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Begründungstext für den Vorschlag; null ohne Mietspiegelfeld oder ohne Vorschlag. */
export function reasonFor(c: RentCheck, locale: string, currency: string) {
  if (!c.index || !c.field || !c.comp || c.suggestion == null || c.area <= 0)
    return undefined;
  return rentIndexReason({
    indexName: c.index.name,
    qualified: c.index.qualified,
    field: c.field,
    traits: c.traits,
    adjustPct: c.adjust,
    perM2: c.comp.perM2,
    newPerM2: Math.round((c.suggestion / c.area) * 100) / 100,
    fmt: (x) => money(x, locale, currency),
  });
}

/** Was die Erhöhung begrenzt: Mietspiegel oder Kappungsgrenze, dazu eine laufende Sperrfrist. */
export async function LimitText({ check: c, df, now }: { check: RentCheck; df: string; now: Date }) {
  const t = await getTranslations("rentIndex");
  const cap = c.lease.unit.building.property.rentCapPercent;
  return (
    <>
      {c.limit ? (c.limit.by === "KAPPUNG" ? t("cap", { cap }) : t("limitIndex")) : "–"}
      {c.limit?.reached && ` · ${t("limitReached")}`}
      {c.requestFrom > now && <div className="text-xs text-muted-foreground">{t("limitLock", { date: date(c.requestFrom, df) })}</div>}
    </>
  );
}

/** Vergleichsmiete laut Mietspiegel auf der Vertragsseite (Issue 04). */
export async function RentIndexCard({
  check: c,
  locale,
  currency,
  df,
}: {
  check: RentCheck;
  locale: string;
  currency: string;
  df: string;
}) {
  const t = await getTranslations();
  const m = (x: number) => money(x, locale, currency);
  const p = c.lease.unit.building.property;
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{t("rentIndex.cardTitle")}</CardTitle>
        {c.suggestion != null && !c.pending && (
          <RentIncreaseDialog
            leaseId={c.lease.id}
            effectiveGuess={iso(c.effectiveFrom)}
            capBase={c.capBase}
            capPercent={p.rentCapPercent}
            newRent={c.suggestion}
            reason={reasonFor(c, locale, currency)}
            triggerLabel={t("rentIndex.prepare")}
          />
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {!c.index ? (
          <p className="text-muted-foreground">
            {t("rentIndex.noIndex", { city: p.city })}
          </p>
        ) : !c.comp ? (
          <p className="text-muted-foreground">
            {t("rentIndex.noField", { name: c.index.name })}
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            <dt className="text-muted-foreground">{t("rentIndex.current")}</dt>
            <dd>
              {m(c.current)}
              {c.perM2 != null && (
                <span className="text-muted-foreground">
                  {" "}
                  ({m(c.perM2)}/m²)
                </span>
              )}
            </dd>
            <dt className="text-muted-foreground">{t("rentIndex.span")}</dt>
            <dd>
              {m(c.comp.perM2.low)} – {m(c.comp.perM2.high)}/m²{" "}
              <span className="text-muted-foreground">
                (Ø {m(c.comp.perM2.mid)})
              </span>
            </dd>
            {!!c.adjust && (
              <>
                <dt className="text-muted-foreground">{t("rentIndex.adjust")}</dt>
                <dd>
                  {c.adjust > 0 ? "+" : "−"}
                  {Math.abs(c.adjust).toLocaleString(locale)} %
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">
              {t("rentIndex.comparative")}
            </dt>
            <dd>
              {m(c.comp.monthly.low)} – {m(c.comp.monthly.high)}
            </dd>
            <dt className="text-muted-foreground">
              {t("rentIndex.cap", { cap: p.rentCapPercent })}
            </dt>
            <dd>{c.capMax != null ? m(c.capMax) : "–"}</dd>
            <dt className="text-muted-foreground">
              {t("rentIndex.requestFrom")}
            </dt>
            <dd>{date(c.requestFrom, df)}</dd>
            <dt className="text-muted-foreground">
              {t("rentIndex.effectiveFrom")}
            </dt>
            <dd>{date(c.effectiveFrom, df)}</dd>
            <dt className="text-muted-foreground">
              {t("rentIndex.suggestion")}
            </dt>
            <dd className="font-medium">
              {c.suggestion != null
                ? `${m(c.suggestion)} (+${m(c.suggestion - c.current)}${c.increasePct != null ? `, +${c.increasePct.toLocaleString(locale)} %` : ""})`
                : t("rentIndex.noIncrease")}
            </dd>
            <dt className="text-muted-foreground">{t("rentIndex.limit")}</dt>
            <dd>
              <LimitText check={c} df={df} now={new Date()} />
            </dd>
          </dl>
        )}
        {c.pending && (
          <p className="text-xs text-amber-600">{t("rentIndex.pending")}</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Mietspiegel anlegen: Kopfdaten und Felder als CSV (Issue 04). */
export async function RentIndexDialog() {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm">
          <Plus className="size-4" />
          {t("rentIndex.new")}
        </Button>
      }
      title={t("rentIndex.new")}
      action={createRentIndex}
      submitLabel={t("common.create")}
    >
      <TextField name="name" label={t("rentIndex.name")} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="city" label={t("rentIndex.city")} />
        <SelectField
          name="qualified"
          label={t("rentIndex.qualified")}
          defaultValue="0"
          options={[
            { value: "0", label: t("rentIndex.simple") },
            { value: "1", label: t("rentIndex.qualifiedYes") },
          ]}
        />
        <TextField
          name="validFrom"
          label={t("rentIndex.validFrom")}
          type="date"
        />
        <TextField
          name="validTo"
          label={t("rentIndex.validTo")}
          type="date"
          required={false}
        />
      </div>
      <TextField name="file" label={t("rentIndex.file")} type="file" />
    </CrudDialog>
  );
}
