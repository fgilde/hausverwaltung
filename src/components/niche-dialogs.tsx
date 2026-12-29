import { Plus, Pencil } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";
import { createInsurance, updateInsurance, upsertPropertyTax } from "@/server/actions/niche";
import { BuildingField } from "@/components/building-field";

type Opt = { value: string; label: string };
const today = () => new Date().toISOString().slice(0, 10);
const INS_TYPES = ["GEBAEUDE", "HAFTPFLICHT", "GLAS", "ELEMENTAR", "RECHTSSCHUTZ", "SONSTIGES"];

type InsuranceData = {
  id: string;
  propertyId: string;
  buildingId: string | null;
  type: string;
  insurer: string;
  policyNo: string | null;
  premium: number;
  startDate: Date | null;
  endDate: Date | null;
  note: string | null;
};
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);

/**
 * Neue Police oder, mit insurance, bestehende bearbeiten (#160).
 * buildings: Gebäude von Objekten mit mehreren Häusern („Objekt – Gebäude“); der Server prüft die Zugehörigkeit.
 */
export async function InsuranceDialog({ properties, buildings = [], insurance: i }: { properties: Opt[]; buildings?: Opt[]; insurance?: InsuranceData }) {
  const t = await getTranslations();
  const typeOpts = await getTranslations("insuranceType").then((tt) =>
    INS_TYPES.map((k) => ({ value: k, label: tt(k) })),
  );
  return (
    <CrudDialog
      trigger={
        i ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm">
            <Plus className="size-4" />
            {t("insurance.new")}
          </Button>
        )
      }
      title={i ? t("insurance.edit") : t("insurance.new")}
      action={i ? updateInsurance : createInsurance}
      submitLabel={i ? t("common.save") : t("common.create")}
    >
      {i && <input type="hidden" name="id" value={i.id} />}
      <SelectField name="propertyId" label={t("units.property")} options={properties} defaultValue={i?.propertyId} />
      <BuildingField buildings={buildings} defaultValue={i?.buildingId} hint={t("insurance.buildingHint")} />
      <SelectField name="type" label={t("fields.type")} defaultValue={i?.type ?? "GEBAEUDE"} options={typeOpts} />
      <TextField name="insurer" label={t("insurance.insurer")} defaultValue={i?.insurer} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="policyNo" label={t("insurance.policyNo")} required={false} defaultValue={i?.policyNo ?? undefined} />
        <TextField name="premium" label={t("insurance.premium")} type="number" step="0.01" defaultValue={i?.premium ?? 0} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <TextField name="startDate" label={t("insurance.start")} type="date" required={false} defaultValue={i ? day(i.startDate) : today()} />
        <TextField name="endDate" label={t("insurance.end")} type="date" required={false} defaultValue={day(i?.endDate ?? null)} />
      </div>
      <TextField name="note" label={t("rentComponent.note")} required={false} defaultValue={i?.note ?? undefined} />
    </CrudDialog>
  );
}

type TaxData = {
  aktenzeichen: string | null;
  grundsteuerwert: string | null;
  messbetrag: string | null;
  hebesatz: string | null;
  note: string | null;
};

export async function PropertyTaxDialog({
  propertyId,
  tax,
}: {
  propertyId: string;
  tax?: TaxData;
}) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
          <Pencil className="size-4" />
        </Button>
      }
      title={t("grundsteuer.edit")}
      action={upsertPropertyTax}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      <TextField name="aktenzeichen" label={t("grundsteuer.aktenzeichen")} required={false} defaultValue={tax?.aktenzeichen ?? undefined} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="grundsteuerwert" label={t("grundsteuer.grundsteuerwert")} type="number" step="0.01" required={false} defaultValue={tax?.grundsteuerwert ?? undefined} />
        <TextField name="messbetrag" label={t("grundsteuer.messbetrag")} type="number" step="0.01" required={false} defaultValue={tax?.messbetrag ?? undefined} />
      </div>
      <TextField name="hebesatz" label={t("grundsteuer.hebesatz")} type="number" step="0.01" required={false} defaultValue={tax?.hebesatz ?? undefined} />
      <TextField name="note" label={t("rentComponent.note")} required={false} defaultValue={tax?.note ?? undefined} />
    </CrudDialog>
  );
}
