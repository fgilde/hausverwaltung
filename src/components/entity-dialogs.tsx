import { Plus, Pencil, Repeat } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { acquisitionTotals, suggestedAfaBasis } from "@/lib/acquisition-costs";
import { requireUser } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CalibrationField } from "@/components/calibration-field";
import { TextField, TextAreaField, SelectField, CustomFields } from "@/components/form-fields";
import {
  createProperty,
  updateProperty,
  createBuilding,
  updateBuilding,
  createUnit,
  updateUnit,
  createMeter,
  updateMeter,
  createReading,
  exchangeMeterAction,
} from "@/server/actions/objects";
import { createPerson, updatePerson } from "@/server/actions/persons";
import { READING_REASONS } from "@/lib/schemas";

function CreateTrigger({ label }: { label: string }) {
  return (
    <Button size="sm">
      <Plus className="size-4" />
      {label}
    </Button>
  );
}

function EditTrigger({ label }: { label: string }) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={label}>
      <Pencil className="size-4" />
    </Button>
  );
}

async function opts(ns: string, keys: string[]) {
  const t = await getTranslations(ns);
  return keys.map((k) => ({ value: k, label: t(k) }));
}

type PropertyData = {
  id: string;
  name: string;
  street: string;
  zip: string;
  city: string;
  type: string;
  management: string;
  meaTotal?: number;
  feeType?: string;
  feeValue?: string;
  areaModel?: boolean;
  totalArea?: string;
  /** Abrechnungszeitraum ab Monat 1–12 */
  billingStartMonth?: number;
  custom?: Record<string, string>;
  /** Steuer (#103) */
  buildYear?: number | null;
  afaBasis?: string;
  afaStart?: Date | null;
  afaRate?: string;
  afaDegressive?: boolean;
  /** Vorschlag (Kaufpreis + Erwerbsnebenkosten ohne Finanzierung) × Gebäudeanteil; nur Hinweis */
  afaSuggestion?: number | null;
  landlordId?: string | null;
  rentCapPercent?: number;
};

// Personen als Eigentümer/Vermieter-Auswahl (#121); je Request einmal, auch wenn die Liste viele Dialoge rendert.
const landlordOptions = cache(async (tenantId: string) =>
  (await prisma.person.findMany({
    where: { tenantId, type: { notIn: ["MIETER", "INTERESSENT", "HANDWERKER"] } },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  })).map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` })),
);

/** Monatsnamen in der Sprache der Oberfläche für den Startmonat des Abrechnungszeitraums. */
async function monthOptions() {
  const locale = await getLocale();
  return Array.from({ length: 12 }, (_, i) => ({
    value: String(i + 1),
    label: new Date(Date.UTC(2000, i, 1)).toLocaleDateString(locale, { month: "long", timeZone: "UTC" }),
  }));
}

/** AfA-Felder eines Objekts für PropertyDialog (#103). */
export function propertyTaxData(
  p: { buildYear: number | null; afaBasis: unknown; afaStart: Date | null; afaRate: unknown; afaDegressive: boolean; purchasePrice?: unknown; purchaseCosts?: unknown; buildingSharePct?: unknown },
  acquisitionCosts?: { kind: string; amount: unknown }[],
) {
  const price = p.purchasePrice != null ? Number(p.purchasePrice) : null;
  const totals = acquisitionTotals(acquisitionCosts ?? [], p.purchaseCosts != null ? Number(p.purchaseCosts) : null);
  return {
    // nur mit geladenen Posten, sonst fehlten die Nebenkosten im Vorschlag
    afaSuggestion: acquisitionCosts ? suggestedAfaBasis(price, totals.capitalized, p.buildingSharePct != null ? Number(p.buildingSharePct) : null) : null,
    buildYear: p.buildYear,
    afaBasis: p.afaBasis != null ? String(p.afaBasis) : undefined,
    afaStart: p.afaStart,
    afaRate: p.afaRate != null ? String(p.afaRate) : undefined,
    afaDegressive: p.afaDegressive,
  };
}

export async function PropertyDialog({
  property,
  customDefs = [],
}: {
  property?: PropertyData;
  customDefs?: { key: string; label: string }[];
}) {
  const t = await getTranslations();
  const edit = !!property;
  return (
    <CrudDialog
      trigger={edit ? <EditTrigger label={t("common.edit")} /> : <CreateTrigger label={t("properties.new")} />}
      title={edit ? t("properties.edit") : t("properties.new")}
      action={edit ? updateProperty : createProperty}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit && <input type="hidden" name="id" value={property!.id} />}
      <TextField name="name" label={t("fields.name")} defaultValue={property?.name} />
      <TextField name="street" label={t("fields.street")} defaultValue={property?.street} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="zip" label={t("fields.zip")} defaultValue={property?.zip} />
        <TextField name="city" label={t("fields.city")} defaultValue={property?.city} />
      </div>
      <SelectField
        name="type"
        label={t("fields.type")}
        defaultValue={property?.type ?? "WOHNEN"}
        options={await opts("propertyType", ["WOHNEN", "GEWERBE", "GEMISCHT"])}
      />
      <SelectField
        name="management"
        label={t("fields.management")}
        defaultValue={property?.management ?? "MIET"}
        options={await opts("managementType", ["MIET", "WEG"])}
      />
      <SelectField
        name="landlordId"
        label={t("properties.landlord")}
        defaultValue={property?.landlordId ?? ""}
        options={[{ value: "", label: t("properties.landlordSelf") }, ...(await landlordOptions((await requireUser()).tenantId))]}
      />
      <SelectField
        name="rentCapPercent"
        label={t("rentIncrease.capPercent")}
        defaultValue={String(property?.rentCapPercent ?? 20)}
        options={[
          { value: "20", label: "20 %" },
          { value: "15", label: t("rentIncrease.cap15") },
        ]}
      />
      <TextField
        name="meaTotal"
        label={t("weg.meaTotalLabel")}
        type="number"
        step="any"
        required={false}
        defaultValue={property?.meaTotal ?? 1000}
      />
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="feeType"
          label={t("fee.type")}
          defaultValue={property?.feeType ?? "PAUSCHAL"}
          options={await opts("feeType", ["PAUSCHAL", "PRO_EINHEIT", "PROZENT", "KEINE"])}
        />
        <TextField
          name="feeValue"
          label={t("fee.value")}
          type="number"
          step="0.01"
          required={false}
          defaultValue={property?.feeValue}
        />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="areaModel"
          label={t("areaModel.enable")}
          defaultValue={property?.areaModel ? "true" : "false"}
          options={[
            { value: "false", label: t("common.no") },
            { value: "true", label: t("common.yes") },
          ]}
        />
        <TextField
          name="totalArea"
          label={t("areaModel.totalArea")}
          type="number"
          step="0.01"
          required={false}
          defaultValue={property?.totalArea}
        />
      </div>
      <SelectField
        name="billingStartMonth"
        label={t("properties.billingStartMonth")}
        defaultValue={String(property?.billingStartMonth ?? 1)}
        options={await monthOptions()}
      />
      <p className="pt-2 text-sm font-medium">{t("tax.section")}</p>
      <div className="grid grid-cols-2 gap-4">
        <TextField name="afaBasis" label={t("tax.afaBasis")} type="number" step="0.01" required={false} defaultValue={property?.afaBasis} />
        <TextField name="afaStart" label={t("tax.afaStart")} type="date" required={false} defaultValue={property?.afaStart?.toISOString().slice(0, 10)} />
        <TextField name="buildYear" label={t("tax.buildYear")} type="number" step="1" required={false} defaultValue={property?.buildYear != null ? String(property.buildYear) : undefined} />
        <TextField name="afaRate" label={t("tax.afaRate")} type="number" step="0.01" required={false} defaultValue={property?.afaRate} />
      </div>
      {property?.afaSuggestion != null && (
        <p className="text-xs text-muted-foreground" data-testid="afa-suggestion">
          {t("tax.afaSuggestion", { amount: property.afaSuggestion.toLocaleString(await getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}
        </p>
      )}
      <SelectField
        name="afaDegressive"
        label={t("tax.afaMethod")}
        defaultValue={property?.afaDegressive ? "true" : "false"}
        options={[
          { value: "false", label: t("tax.linear") },
          { value: "true", label: t("tax.degressive") },
        ]}
      />
      <p className="text-xs text-muted-foreground">{t("tax.afaHint")}</p>
      {customDefs.map((d) => (
        <TextField
          key={d.key}
          name={`cf_${d.key}`}
          label={d.label}
          required={false}
          defaultValue={property?.custom?.[d.key]}
        />
      ))}
    </CrudDialog>
  );
}

export async function BuildingDialog({
  propertyId,
  building,
}: {
  propertyId: string;
  building?: { id: string; name: string };
}) {
  const t = await getTranslations();
  const edit = !!building;
  return (
    <CrudDialog
      trigger={edit ? <EditTrigger label={t("common.edit")} /> : <CreateTrigger label={t("buildings.new")} />}
      title={edit ? t("buildings.edit") : t("buildings.new")}
      action={edit ? updateBuilding : createBuilding}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit ? (
        <input type="hidden" name="id" value={building!.id} />
      ) : (
        <input type="hidden" name="propertyId" value={propertyId} />
      )}
      <TextField name="name" label={t("fields.name")} defaultValue={building?.name} />
    </CrudDialog>
  );
}

type UnitData = {
  id: string;
  label: string;
  type: string;
  area: string;
  rooms?: string;
  heatingArea?: string;
  mea?: string;
  excludeFromOccupancy?: boolean;
  wohnlage?: string | null;
  rentIndexAdjust?: string;
  rentIndexNote?: string | null;
  custom?: Record<string, string>;
};

// Neu anlegen: entweder fest `buildingId` (auch "property:<id>", legt bei Bedarf das
// Standardgebäude an) oder eine Auswahl `buildings` (Objekt · Gebäude).
export async function UnitDialog({
  buildingId,
  buildings,
  unit,
  customDefs = [],
}: {
  buildingId?: string;
  buildings?: { value: string; label: string }[];
  unit?: UnitData;
  customDefs?: { key: string; label: string }[];
}) {
  const t = await getTranslations();
  const edit = !!unit;
  return (
    <CrudDialog
      trigger={edit ? <EditTrigger label={t("common.edit")} /> : <CreateTrigger label={t("units.new")} />}
      title={edit ? t("units.edit") : t("units.new")}
      action={edit ? updateUnit : createUnit}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit ? (
        <input type="hidden" name="id" value={unit!.id} />
      ) : buildings ? (
        <SelectField name="buildingId" label={t("units.building")} options={buildings} />
      ) : (
        <input type="hidden" name="buildingId" value={buildingId} />
      )}
      <TextField name="label" label={t("fields.label")} defaultValue={unit?.label} />
      <SelectField
        name="type"
        label={t("fields.type")}
        defaultValue={unit?.type ?? "WOHNUNG"}
        options={await opts("unitType", ["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"])}
      />
      <div className="grid grid-cols-3 gap-4">
        <TextField name="area" label={t("fields.area")} type="number" step="0.01" defaultValue={unit?.area} />
        <TextField name="heatingArea" label={t("fields.heatingArea")} type="number" step="0.01" required={false} defaultValue={unit?.heatingArea} />
        <TextField
          name="rooms"
          label={t("fields.rooms")}
          type="number"
          step="0.5"
          required={false}
          defaultValue={unit?.rooms}
        />
      </div>
      <TextField
        name="mea"
        label={t("fields.mea")}
        type="number"
        step="any"
        required={false}
        defaultValue={unit?.mea}
      />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="excludeFromOccupancy" defaultChecked={unit?.excludeFromOccupancy} className="mt-0.5 size-4" />
        <span>
          {t("units.excludeFromOccupancy")}
          <span className="block text-xs text-muted-foreground">{t("units.excludeFromOccupancyHint")}</span>
        </span>
      </label>
      {/* Wohnwertmerkmale für den Mietspiegel (Issue 04) */}
      <div className="grid grid-cols-2 gap-4">
        <SelectField
          name="wohnlage"
          label={t("rentIndex.location")}
          defaultValue={unit?.wohnlage ?? ""}
          options={[{ value: "", label: t("common.none") }, ...["EINFACH", "MITTEL", "GUT"].map((l) => ({ value: l, label: t(`rentIndex.loc.${l}`) }))]}
        />
        <TextField name="rentIndexAdjust" label={t("rentIndex.adjust")} type="number" step="0.01" required={false} defaultValue={unit?.rentIndexAdjust} />
      </div>
      <TextAreaField name="rentIndexNote" label={t("rentIndex.features")} rows={2} defaultValue={unit?.rentIndexNote ?? ""} />
      <CustomFields defs={customDefs} values={unit?.custom} />
    </CrudDialog>
  );
}

type PersonData = {
  id: string;
  firstName: string;
  lastName: string;
  salutation?: string | null;
  email?: string | null;
  phone?: string | null;
  type?: string;
  note?: string | null;
  iban?: string | null;
  accountHolder?: string | null;
  address?: string | null;
  custom?: Record<string, string>;
};

export async function PersonDialog({
  person,
  customDefs = [],
}: {
  person?: PersonData;
  customDefs?: { key: string; label: string }[];
}) {
  const t = await getTranslations();
  const edit = !!person;
  return (
    <CrudDialog
      trigger={edit ? <EditTrigger label={t("common.edit")} /> : <CreateTrigger label={t("persons.new")} />}
      title={edit ? t("persons.edit") : t("persons.new")}
      action={edit ? updatePerson : createPerson}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit && <input type="hidden" name="id" value={person!.id} />}
      <SelectField
        name="salutation"
        label={t("persons.salutation")}
        defaultValue={person?.salutation ?? ""}
        options={[{ value: "", label: t("salutation.none") }, ...(await opts("salutation", ["FRAU", "HERR", "DIVERS", "FIRMA"]))]}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="firstName" label={t("fields.firstName")} required={false} defaultValue={person?.firstName} />
        <TextField name="lastName" label={t("fields.lastName")} defaultValue={person?.lastName} />
      </div>
      <TextField
        name="email"
        label={t("fields.email")}
        type="email"
        required={false}
        defaultValue={person?.email ?? undefined}
      />
      <TextField
        name="phone"
        label={t("fields.phone")}
        required={false}
        defaultValue={person?.phone ?? undefined}
      />
      <TextAreaField
        name="address"
        label={t("persons.address")}
        rows={2}
        defaultValue={person?.address ?? undefined}
      />
      <SelectField
        name="type"
        label={t("persons.group")}
        defaultValue={person?.type ?? "SONSTIGE"}
        options={await opts("personType", [
          "MIETER",
          "EIGENTUEMER",
          "INTERESSENT",
          "HANDWERKER",
          "MAKLER",
          "BANK",
          "SONSTIGE",
        ])}
      />
      <TextField
        name="note"
        label={t("persons.note")}
        required={false}
        defaultValue={person?.note ?? undefined}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="iban" label={t("fields.iban")} required={false} defaultValue={person?.iban ?? undefined} />
        <TextField
          name="accountHolder"
          label={t("fields.accountHolder")}
          required={false}
          defaultValue={person?.accountHolder ?? undefined}
        />
      </div>
      <CustomFields defs={customDefs} values={person?.custom} />
    </CrudDialog>
  );
}

const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10);

// Vorschläge für den Einbauort (#162), Freitext bleibt möglich
const METER_LOCATIONS = ["Bad", "Küche", "WC", "Flur", "Waschkeller", "Heizraum", "Hausanschlussraum", "Treppenhaus", "Garten", "Keller"];

// Zähler anlegen bzw. bearbeiten (#145): Funk-ID (#146), Einbaudatum, Eichfrist; Einbauort/Schlagworte,
// Haupt- und Allgemeinzähler mit propertyId statt unitId (#162)
export async function MeterDialog({
  unitId,
  propertyId,
  meter,
  triggerLabel,
}: {
  unitId?: string;
  propertyId?: string;
  meter?: {
    id: string; type: string; serialNo: string; radioId: string | null; installedAt: Date | null; calibratedUntil: Date | null;
    location: string | null; tags: string[];
    propertyId?: string | null; buildingId?: string | null; // Zähler am Objekt: Gebäude (Haupt-/Allgemeinzähler eines Hauses)
  };
  triggerLabel?: string;
}) {
  const t = await getTranslations();
  const edit = !!meter;
  // Gebäude nur bei Zählern am Objekt; Zähler einer Einheit gehören zu deren Gebäude
  const meterPropertyId = meter ? meter.propertyId : unitId ? null : propertyId;
  const buildings = meterPropertyId
    ? await prisma.building.findMany({
        where: { tenantId: (await requireUser()).tenantId, propertyId: meterPropertyId },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  return (
    <CrudDialog
      trigger={edit ? <EditTrigger label={t("common.edit")} /> : <CreateTrigger label={triggerLabel ?? t("unitDetail.newMeter")} />}
      title={edit ? t("meters.edit") : (triggerLabel ?? t("unitDetail.newMeter"))}
      action={edit ? updateMeter : createMeter}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit ? (
        <input type="hidden" name="id" value={meter!.id} />
      ) : (
        <input type="hidden" name={unitId ? "unitId" : "propertyId"} value={unitId ?? propertyId} />
      )}
      <SelectField
        name="type"
        label={t("fields.meterType")}
        defaultValue={meter?.type ?? "STROM"}
        options={await opts("meterType", ["STROM", "GAS", "WASSER_KALT", "WASSER_WARM", "WAERME"])}
      />
      {(buildings.length > 1 || meter?.buildingId) && (
        <div className="space-y-1.5">
          <SelectField
            name="buildingId"
            label={t("meters.building")}
            defaultValue={meter?.buildingId ?? ""}
            options={[{ value: "", label: t("meters.wholeProperty") }, ...buildings.map((b) => ({ value: b.id, label: b.name }))]}
          />
          <p className="text-xs text-muted-foreground">{t("meters.buildingHint")}</p>
        </div>
      )}
      <TextField name="serialNo" label={t("fields.serialNo")} defaultValue={meter?.serialNo} />
      <TextField name="radioId" label={t("meters.radioId")} required={false} defaultValue={meter?.radioId ?? undefined} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="location">{t("meters.location")}</Label>
          <Input id="location" name="location" list="meter-locations" defaultValue={meter?.location ?? undefined} />
          <datalist id="meter-locations">
            {METER_LOCATIONS.map((l) => (<option key={l} value={l} />))}
          </datalist>
        </div>
        <TextField name="tags" label={t("meters.tags")} required={false} defaultValue={meter?.tags.join(", ")} />
      </div>
      <TextField name="installedAt" label={t("meters.installedAt")} type="date" required={false} defaultValue={day(meter?.installedAt)} />
      <CalibrationField defaultValue={day(meter?.calibratedUntil)} />
    </CrudDialog>
  );
}

// Zählerwechsel (#141): alter Zähler Endstand + Ausbau, neuer Zähler mit Anfangsstand
export async function MeterExchangeDialog({ meterId }: { meterId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="outline" size="sm">
          <Repeat className="size-4" />
          {t("unitDetail.exchangeMeter")}
        </Button>
      }
      title={t("unitDetail.exchangeMeter")}
      action={exchangeMeterAction}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="meterId" value={meterId} />
      <TextField name="date" label={t("unitDetail.exchangeDate")} type="date" />
      <TextField name="finalValue" label={t("unitDetail.finalValue")} type="number" step="0.001" />
      <TextField name="serialNo" label={t("unitDetail.newSerialNo")} />
      <TextField name="initialValue" label={t("unitDetail.initialValue")} type="number" step="0.001" defaultValue="0" />
    </CrudDialog>
  );
}

/** meter: Einbauort und Nummer im Titel (#162), damit bei mehreren Zählern klar ist, welcher abgelesen wird. */
export async function ReadingDialog({ meterId, meter }: { meterId: string; meter?: { serialNo: string; location: string | null } }) {
  const t = await getTranslations();
  const which = meter ? [meter.location, meter.serialNo].filter(Boolean).join(" · ") : "";
  return (
    <CrudDialog
      trigger={
        <Button variant="outline" size="sm">
          <Plus className="size-4" />
          {t("unitDetail.newReading")}
        </Button>
      }
      title={which ? `${t("unitDetail.newReading")}: ${which}` : t("unitDetail.newReading")}
      action={createReading}
      submitLabel={t("common.create")}
    >
      <input type="hidden" name="meterId" value={meterId} />
      <TextField name="date" label={t("fields.date")} type="date" />
      <TextField name="value" label={t("fields.value")} type="number" step="0.001" />
      {/* Ablesegrund (#145): Mieterwechsel teilt den Verbrauch in der Abrechnung */}
      <SelectField
        name="reason"
        label={t("meters.reason")}
        defaultValue=""
        options={[{ value: "", label: "–" }, ...(await opts("readingReason", [...READING_REASONS]))]}
      />
      <TextField name="note" label={t("fields.note")} required={false} />
    </CrudDialog>
  );
}
