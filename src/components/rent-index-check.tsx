import { getTranslations } from "next-intl/server";
import { money, date } from "@/lib/format";
import { rentIndexReason } from "@/lib/rent-index";
import type { RentCheck } from "@/server/rent-index";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RentIncreaseDialog } from "@/components/lease-dialogs";
import { Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { createRentIndex, saveUnitRentTraits } from "@/server/actions/rent-index";
import { LOCATIONS } from "@/lib/rent-index";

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
    modifiers: c.modifiers,
    perM2: c.comp.perM2,
    newPerM2: Math.round((c.suggestion / c.area) * 100) / 100,
    fmt: (x) => money(x, locale, currency),
  });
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
        <div className="flex gap-2">
        {c.index && <RentTraitsDialog check={c} locale={locale} currency={currency} />}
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
        </div>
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
            {(c.modifiers.length > 0 || !!c.adjust) && (
              <>
                <dt className="text-muted-foreground">{t("rentIndex.adjustments")}</dt>
                <dd className="sm:col-span-3">
                  {[
                    ...c.modifiers.map((x) => `${x.label} ${fmtMod(x.kind, x.value, locale, currency)}`),
                    ...(c.adjust ? [fmtMod("PROZENT", c.adjust, locale, currency)] : []),
                  ].join(" · ")}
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
                ? `${m(c.suggestion)} (+${m(c.suggestion - c.current)})`
                : t("rentIndex.noIncrease")}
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

/** Wert eines Zu-/Abschlags mit Vorzeichen und Einheit. */
function fmtMod(kind: string, v: number, locale: string, currency: string) {
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return kind === "EUR_M2"
    ? `${sign}${money(Math.abs(v), locale, currency)}/m²`
    : `${sign}${Math.abs(v).toLocaleString(locale)} %`;
}

/** Wohnlage und Zu-/Abschläge der Einheit laut Mietspiegel wählen (Merkmale je Mietspiegel aus der Importdatei). */
export async function RentTraitsDialog({
  check: c,
  locale,
  currency,
}: {
  check: RentCheck;
  locale: string;
  currency: string;
}) {
  const t = await getTranslations();
  const u = c.lease.unit;
  const mods = c.index?.modifiers ?? [];
  const chosen = new Map(c.modifiers.map((m) => [m.label, m.value]));
  const num = (x: unknown) => (x == null ? null : Number(x));
  const groups = [...new Set(mods.map((m) => m.group ?? ""))];
  return (
    <CrudDialog
      trigger={
        <Button variant="outline" size="sm">
          <SlidersHorizontal className="size-4" />
          {t("rentIndex.traits")}
        </Button>
      }
      title={`${t("rentIndex.traits")} · ${u.building.property.name} · ${u.label}`}
      action={saveUnitRentTraits}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="unitId" value={u.id} />
      <input type="hidden" name="rentIndexId" value={c.index?.id ?? ""} />
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="wohnlage"
          label={t("rentIndex.location")}
          defaultValue={u.wohnlage ?? ""}
          options={[
            { value: "", label: t("common.none") },
            ...LOCATIONS.map((l) => ({ value: l, label: t(`rentIndex.loc.${l}`) })),
          ]}
        />
        <TextField
          name="rentIndexAdjust"
          label={t("rentIndex.adjust")}
          type="number"
          step="0.01"
          required={false}
          defaultValue={c.adjust ?? undefined}
        />
      </div>
      {groups.map((g) => (
        <fieldset key={g} className="space-y-3">
          {g && <legend className="mb-2 text-sm font-medium">{g}</legend>}
          {mods
            .filter((m) => (m.group ?? "") === g)
            .map((m) => {
              const lo = num(m.low);
              const hi = num(m.high);
              const cur = chosen.get(m.label);
              if (lo != null && hi != null && lo === hi)
                return (
                  <SelectField
                    key={m.id}
                    name={`mod:${m.id}`}
                    label={m.label}
                    defaultValue={cur != null ? String(lo) : ""}
                    options={[
                      { value: "", label: "–" },
                      { value: String(lo), label: fmtMod(m.kind, lo, locale, currency) },
                    ]}
                  />
                );
              const range =
                lo == null && hi == null
                  ? m.kind === "EUR_M2" ? "€/m²" : "%"
                  : `${fmtMod(m.kind, Math.min(lo ?? hi!, hi ?? lo!), locale, currency)} … ${fmtMod(m.kind, Math.max(lo ?? hi!, hi ?? lo!), locale, currency)}`;
              return (
                <TextField
                  key={m.id}
                  name={`mod:${m.id}`}
                  label={`${m.label} (${range})`}
                  type="number"
                  step="0.01"
                  required={false}
                  defaultValue={cur}
                />
              );
            })}
        </fieldset>
      ))}
    </CrudDialog>
  );
}
