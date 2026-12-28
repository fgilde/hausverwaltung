import { Pencil, Plus, Receipt } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { createCost, updateCost } from "@/server/actions/costs";
import { ScopeField } from "@/components/weg-dialogs";
import { ServicePeriodField } from "@/components/service-period-field";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { accountChoice, accountOptions, defaultValues } from "@/lib/cost-account";
import { AccountDefaults } from "@/components/account-defaults";
import { KeyInputs } from "@/components/key-inputs";
import { loadAccountContext } from "@/server/cost-types";
const UNIT_TYPES = ["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"];

/** Vorhandene Position zum Bearbeiten (#97). */
/** Zeitraum eines Mietverhältnisses für die Beschriftung, z. B. „01.01.–30.06.“ */
const leaseSpan = (l: { startDate: Date; endDate: Date | null }) => {
  const f = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.`;
  return `${f(l.startDate)}–${l.endDate ? f(l.endDate) : "…"}`;
};

export type CostEdit = {
  id: string;
  type: string;
  accountId?: string | null;
  amount: number;
  bookings?: unknown[]; // Einzelbuchungen (#204): Betrag = Summe, nicht direkt änderbar
  taxDeductible?: number | null; // Werbungskosten Anlage V (#205)
  method: string;
  umlagefaehig: boolean;
  subcommunityId: string | null;
  buildingId?: string | null; // nur Einheiten dieses Gebäudes
  unitTypes: string[];
  consumptionSharePct: number | null;
  note: string | null;
  internalNote?: string | null;
  co2Cost: number | null;
  co2Kg: number | null;
  externalProvider: string | null;
  externalDate: Date | null;
  serviceStart?: Date | null;
  serviceEnd?: Date | null;
  shares?: Record<string, number>;
  keyId?: string | null;
  method2?: string | null;
  key2Id?: string | null;
  share1Pct?: number | null;
  s35aKind?: string | null;
  s35aAmount?: number | null;
};

export async function CostDialog({
  propertyId,
  year,
  subcommunities = [],
  properties,
  defaults,
  cost,
}: {
  propertyId?: string | null;
  year: number;
  subcommunities?: { value: string; label: string }[]; // Untergemeinschaften (#42)
  /** Aus Dokument (#64): Objekt und Jahr wählbar, Betrag/Notiz vorbefüllt. */
  properties?: { value: string; label: string }[];
  defaults?: { amount?: string; note?: string };
  cost?: CostEdit;
}) {
  const t = await getTranslations();
  // Kontenplan (#202): eigene Konten und Standardkonten der Kostenarten
  const tType = await getTranslations("costType");
  // ohne festes Objekt (aus Dokument) keine eigenen Schlüssel und keine Objekt-Vorgaben
  const ctx = await loadAccountContext((await requireUser()).tenantId, properties ? null : propertyId);
  const accountOpts = accountOptions(ctx.accounts, (k) => tType(k), cost?.accountId, ctx.types, true);
  const initial = cost ? undefined : ctx.defaults[accountOpts[0]?.value ?? ""];
  const tUnit = await getTranslations("unitType");
  // Einheiten des Objekts für Festanteil/Direktbetrag (#120); ohne festes Objekt (aus Dokument) nicht möglich.
  const units = propertyId && !properties
    ? await prisma.unit.findMany({
        where: { tenantId: (await requireUser()).tenantId, building: { propertyId } },
        select: {
          id: true, label: true, building: { select: { name: true } },
          // Mieter im Abrechnungsjahr zur Beschriftung (#289)
          leases: {
            where: { startDate: { lt: new Date(Date.UTC(year + 1, 0, 1)) }, OR: [{ endDate: null }, { endDate: { gte: new Date(Date.UTC(year, 0, 1)) } }] },
            orderBy: { startDate: "asc" }, select: { id: true, startDate: true, endDate: true, renters: { select: { person: { select: { firstName: true, lastName: true } } } } },
          },
        },
        orderBy: [{ building: { name: "asc" } }, { label: "asc" }],
      })
    : [];

  // Startmonat des Abrechnungszeitraums für die Schnellauswahl; ohne festes Objekt Kalenderjahr.
  const prop = propertyId
    ? await prisma.property.findFirst({
        where: { id: propertyId, tenantId: (await requireUser()).tenantId },
        select: { billingStartMonth: true, management: true },
      })
    : null;
  const startMonth = prop?.billingStartMonth ?? 1;

  // Gebäude des Objekts: Auswahl nur, wenn es mehrere gibt (oder die Position schon einem zugeordnet ist).
  // Nicht bei WEG: dort grenzt die Untergemeinschaft („Kreis“) die Einheiten ab.
  const buildings = propertyId && !properties && prop && prop.management !== "WEG"
    ? await prisma.building.findMany({
        where: { tenantId: (await requireUser()).tenantId, propertyId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];

  return (
    <CrudDialog
      trigger={
        cost ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-row-edit="">
            <Pencil className="size-4" />
          </Button>
        ) : properties ? (
          <Button variant="ghost" size="icon" aria-label={t("documents.toCost")} title={t("documents.toCost")}>
            <Receipt className="size-4" />
          </Button>
        ) : (
          <Button size="sm">
            <Plus className="size-4" />
            {t("statements.addCost")}
          </Button>
        )
      }
      title={cost ? t("statements.editCost") : t("statements.addCost")}
      action={cost ? updateCost : createCost}
      submitLabel={cost ? t("common.save") : t("common.create")}
      wide
    >
      {cost && <input type="hidden" name="id" value={cost.id} />}
      {/* #327: am PC zwei Spalten, am Handy untereinander */}
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-x-8 [&>*]:min-w-0">
      <div className="space-y-4">
      {properties ? (
        <>
          <SelectField name="propertyId" label={t("units.property")} options={properties} defaultValue={propertyId ?? undefined} />
          <TextField name="year" label={t("statements.year")} type="number" defaultValue={year} />
        </>
      ) : (
        <>
          <input type="hidden" name="propertyId" value={propertyId ?? ""} />
          <input type="hidden" name="year" value={year} />
        </>
      )}
      <SelectField name="account" label={t("costAccounts.account")} options={accountOpts} defaultValue={cost ? accountChoice(cost) : undefined} />
      <AccountDefaults defaults={ctx.defaults} />
      <TextField name="amount" label={t("fields.amount")} type="number" step="0.01" defaultValue={cost?.amount ?? defaults?.amount} readOnly={!!cost?.bookings?.length} />
      <KeyInputs
        keys={ctx.keys}
        custom
        s35a="amount"
        value={cost ?? defaultValues(initial)}
      />
      {subcommunities.length > 0 && (
        <ScopeField subcommunities={subcommunities} label={t("weg.scope")} wholeLabel={t("weg.wholeCommunity")} defaultValue={cost?.subcommunityId} />
      )}
      {(buildings.length > 1 || cost?.buildingId) && (
        <div className="space-y-1.5">
          <SelectField
            name="buildingId"
            label={t("statements.building")}
            defaultValue={cost?.buildingId ?? ""}
            options={[{ value: "", label: t("statements.wholeProperty") }, ...buildings.map((b) => ({ value: b.id, label: b.name }))]}
          />
          <p className="text-xs text-muted-foreground">{t("statements.buildingHint")}</p>
        </div>
      )}
      {/* Verteilerkreis nach Einheitstyp (#105): z. B. Garagentor nur auf Stellplätze */}
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">{t("statements.unitTypes")}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {UNIT_TYPES.map((k) => (
            <label key={k} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="unitTypes" value={k} defaultChecked={cost?.unitTypes.includes(k)} className="size-4" />
              {tUnit(k)}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("statements.unitTypesHint")}</p>
      </fieldset>
      </div>
      <div className="space-y-4">
      <TextField
        name="consumptionSharePct"
        label={t("statements.consumptionShare")}
        type="number"
        required={false}
        defaultValue={cost?.consumptionSharePct ?? undefined}
      />
      {/* CO2KostAufG (#125): nur bei Heizung/Warmwasser ausgewertet */}
      <div className="grid grid-cols-2 gap-3">
        <TextField name="co2Cost" label={t("statements.co2Cost")} type="number" step="0.01" required={false} defaultValue={cost?.co2Cost ?? undefined} />
        <TextField name="co2Kg" label={t("statements.co2Kg")} type="number" step="0.1" required={false} defaultValue={cost?.co2Kg ?? undefined} />
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">{t("statements.co2Hint")}</p>
      {/* Externe Abrechnung (#120), z. B. Messdienst */}
      <div className="grid grid-cols-2 gap-3">
        <TextField name="externalProvider" label={t("statements.externalProvider")} required={false} defaultValue={cost?.externalProvider ?? undefined} />
        <TextField
          name="externalDate"
          label={t("statements.externalDate")}
          type="date"
          required={false}
          defaultValue={cost?.externalDate ? cost.externalDate.toISOString().slice(0, 10) : undefined}
        />
      </div>
      {/* Leistungszeitraum: Kosten anteilig nach Tagen auf die Abrechnungszeiträume verteilen; Schnellauswahl Jahr/Quartal/Monat */}
      <ServicePeriodField
        year={year}
        startMonth={startMonth}
        defaultStart={cost?.serviceStart ? cost.serviceStart.toISOString().slice(0, 10) : undefined}
        defaultEnd={cost?.serviceEnd ? cost.serviceEnd.toISOString().slice(0, 10) : undefined}
      />
      <SelectField
        ordered
        name="umlagefaehig"
        label={t("statements.umlagefaehig")}
        defaultValue={cost ? String(cost.umlagefaehig) : (initial?.umlagefaehig ?? "true")}
        options={[
          { value: "true", label: t("common.yes") },
          { value: "false", label: t("common.no") },
        ]}
      />
      <TextField name="taxDeductible" label={t("statements.taxDeductible")} type="number" step="0.01" required={false} defaultValue={cost?.taxDeductible ?? undefined} />
      <TextField name="note" label={t("rentComponent.note")} required={false} defaultValue={cost?.note ?? defaults?.note} />
      <TextField name="internalNote" label={t("statements.internalNoteField")} required={false} defaultValue={cost?.internalNote ?? undefined} />
      </div>
      </div>
      {units.length > 0 && (
        <details className="rounded-lg border p-2" open={cost?.method === "CUSTOM"}>
          <summary className="cursor-pointer text-sm font-medium">{t("statements.shares")}</summary>
          <p className="my-1.5 text-xs text-muted-foreground">{t("statements.sharesHint")}</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {units.flatMap((u) =>
              // Mieterwechsel im Jahr (#326): je Mietverhältnis ein eigener Betrag, z. B. aus der Heizkostenabrechnung
              u.leases.length > 1
                ? u.leases.map((l) => (
                    <TextField
                      key={`${u.id}:${l.id}`}
                      name={`share:${u.id}:${l.id}`}
                      label={[l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", "), u.label, leaseSpan(l)].filter(Boolean).join(" · ")}
                      type="number"
                      step="0.01"
                      required={false}
                      defaultValue={cost?.shares?.[`${u.id}:${l.id}`] ?? undefined}
                    />
                  ))
                : [
                    <TextField
                      key={u.id}
                      name={`share:${u.id}`}
                      label={[u.leases.map((l) => l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ")).filter(Boolean).join(" / "), u.building.name, u.label].filter(Boolean).join(" · ")}
                      type="number"
                      step="0.01"
                      required={false}
                      defaultValue={cost?.shares?.[u.id]}
                    />,
                  ],
            )}
          </div>
        </details>
      )}
    </CrudDialog>
  );
}
