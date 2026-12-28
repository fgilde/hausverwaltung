import { Plus, Pencil, CalendarClock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, TextAreaField, SelectField, MultiSelectField, CustomFields } from "@/components/form-fields";
import { NewPersonRows } from "@/components/new-person-rows";
import { AdjustmentFields } from "@/components/adjustment-fields";
import {
  createLease,
  updateLease,
  createComponent,
  adjustComponent,
  createAdjustment,
  upsertDeposit,
  createDepositCharges,
  addDepositDeduction,
  addRenter,
  updateRenter,
  addOccupancy,
  saveReduction,
  saveResident,
  answerRentIncreaseAction,
} from "@/server/actions/leases";
import { requestRentIncrease } from "@/server/actions/letters";

type Opt = { value: string; label: string };
const iso = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);

async function opts(ns: string, keys: string[]): Promise<Opt[]> {
  const t = await getTranslations(ns);
  return keys.map((k) => ({ value: k, label: t(k) }));
}

function CreateTrigger({ label, variant, testId }: { label: string; variant?: "outline"; testId?: string }) {
  return (
    <Button size="sm" variant={variant} data-testid={testId}>
      <Plus className="size-4" />
      {label}
    </Button>
  );
}

type LeaseData = {
  id: string;
  unitId: string;
  startDate: Date;
  endDate: Date | null;
  rentCold: string;
  rentColdStart?: string;
  personCount: number;
  noticePeriodM: number | null;
  paymentReference: string | null;
  note?: string | null;
  custom?: Record<string, string>;
};

export async function LeaseDialog({
  units,
  persons,
  lease,
  presetUnitId,
  presetPersonId,
  triggerLabel,
  customDefs = [],
}: {
  units?: Opt[];
  persons?: Opt[];
  lease?: LeaseData;
  presetUnitId?: string; // Einheit vorbelegt+gesperrt (von Unit-Detail)
  presetPersonId?: string; // Person vorbelegt+gesperrt (von Person-Detail)
  triggerLabel?: string;
  customDefs?: { key: string; label: string }[];
}) {
  const t = await getTranslations();
  const edit = !!lease;
  return (
    <CrudDialog
      trigger={
        edit ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <CreateTrigger label={triggerLabel ?? t("leases.new")} />
        )
      }
      title={edit ? t("leases.edit") : t("leases.new")}
      action={edit ? updateLease : createLease}
      submitLabel={edit ? t("common.save") : t("common.create")}
    >
      {edit && <input type="hidden" name="id" value={lease!.id} />}

      {/* Einheit: im Create + Edit wählbar; per Preset gesperrt */}
      {presetUnitId ? (
        <input type="hidden" name="unitId" value={presetUnitId} />
      ) : (
        <SelectField
          name="unitId"
          label={t("leases.selectUnit")}
          options={units ?? []}
          defaultValue={lease?.unitId}
        />
      )}

      {/* Mieter-Person(en) nur im Create (im Edit über Mieter-Verwaltung).
          Mehrfachauswahl für Verträge mit mehreren Mietern. */}
      {!edit &&
        (presetPersonId ? (
          <input type="hidden" name="personIds" value={presetPersonId} />
        ) : (
          <>
            <MultiSelectField name="personIds" label={t("leases.selectPersons")} options={persons ?? []} />
            <NewPersonRows />
          </>
        ))}
      <div className="grid grid-cols-2 gap-4">
        <TextField name="startDate" label={t("leases.start")} type="date" defaultValue={iso(lease?.startDate)} />
        <TextField
          name="endDate"
          label={t("leases.end")}
          type="date"
          required={false}
          defaultValue={iso(lease?.endDate)}
        />
      </div>
      <TextField
        name="rentCold"
        label={t("leases.coldRent")}
        type="number"
        step="0.01"
        defaultValue={lease?.rentCold}
      />
      {lease && (
        <TextField
          name="rentColdStart"
          label={t("leases.coldRentStart")}
          type="number"
          step="0.01"
          required={false}
          defaultValue={lease.rentColdStart}
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <TextField
          name="personCount"
          label={t("leases.personCount")}
          type="number"
          step="0.5"
          defaultValue={lease?.personCount ?? 1}
        />
        <TextField
          name="noticePeriodM"
          label={t("leases.noticePeriod")}
          type="number"
          required={false}
          defaultValue={lease?.noticePeriodM ?? undefined}
        />
      </div>
      <TextField
        name="paymentReference"
        label={t("leases.paymentReference")}
        required={false}
        defaultValue={lease?.paymentReference ?? undefined}
      />
      <TextAreaField name="note" label={t("fields.note")} rows={3} defaultValue={lease?.note ?? ""} />
      <CustomFields defs={customDefs} values={lease?.custom} />
    </CrudDialog>
  );
}

export async function ComponentDialog({ leaseId }: { leaseId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("rentComponent.new")} variant="outline" />}
      title={t("rentComponent.new")}
      action={createComponent}
      submitLabel={t("common.create")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <SelectField
        name="type"
        label={t("fields.type")}
        options={await opts("rentComponentType", [
          "NEBENKOSTEN",
          "HEIZKOSTEN",
          "PAUSCHALE",
          "STELLPLATZ",
          "MODERNISIERUNG",
          "SONSTIGES",
        ])}
      />
      <TextField name="amount" label={t("fields.value")} type="number" step="0.01" />
      <TextField name="effectiveDate" label={t("rentComponent.effectiveDate")} type="date" required={false} />
      <TextField name="endDate" label={t("rentComponent.endDate")} type="date" required={false} />
      <p className="text-xs text-muted-foreground">{t("rentComponent.dateHint")}</p>
      <TextField name="note" label={t("rentComponent.note")} required={false} />
    </CrudDialog>
  );
}

/** Betrag eines Bestandteils ab Datum ändern (#87), z. B. NK-Vorauszahlung ab Mai 200 statt 150 €. */
export async function ComponentAdjustDialog({ id, amount }: { id: string; amount: number }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("rentComponent.adjust")} title={t("rentComponent.adjust")}>
          <CalendarClock className="size-4" />
        </Button>
      }
      title={t("rentComponent.adjust")}
      action={adjustComponent}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={id} />
      <TextField name="amount" label={t("rentComponent.newAmount")} type="number" step="0.01" defaultValue={String(amount)} />
      <TextField name="effectiveDate" label={t("rentComponent.effectiveDate")} type="date" />
      <p className="text-xs text-muted-foreground">{t("rentComponent.adjustHint")}</p>
    </CrudDialog>
  );
}

export async function AdjustmentDialog({ leaseId, residential }: { leaseId: string; residential: boolean }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("adjustment.new")} variant="outline" />}
      title={t("adjustment.new")}
      action={createAdjustment}
      submitLabel={t("common.create")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <AdjustmentFields
        types={await opts("adjustmentType", residential ? ["STAFFEL", "INDEX", "FREI"] : ["FREI", "STAFFEL", "INDEX"])}
        residential={residential}
        labels={{
          type: t("fields.type"), effectiveDate: t("adjustment.effectiveDate"), newRent: t("adjustment.newRent"),
          indexBase: t("adjustment.indexBase"), indexNew: t("adjustment.indexNew"), freeResidential: t("adjustment.freeResidential"),
        }}
      />
    </CrudDialog>
  );
}

type DepositData = {
  id: string;
  type: string;
  amount: string;
  accountId: string | null;
  interestRate: string | null;
  receivedDate: Date | null;
  returnedDate: Date | null;
};

export async function DepositDialog({
  leaseId,
  deposit,
  accounts,
}: {
  leaseId: string;
  deposit?: DepositData;
  accounts: Opt[];
}) {
  const t = await getTranslations();
  const edit = !!deposit;
  return (
    <CrudDialog
      trigger={<CreateTrigger label={edit ? t("deposit.edit") : t("deposit.set")} variant="outline" />}
      title={edit ? t("deposit.edit") : t("deposit.set")}
      action={upsertDeposit}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <SelectField
        name="type"
        label={t("fields.type")}
        defaultValue={deposit?.type ?? "BAR"}
        options={await opts("depositType", ["BAR", "BUERGSCHAFT", "VERPFAENDET", "KAUTIONSKONTO"])}
      />
      <TextField name="amount" label={t("fields.value")} type="number" step="0.01" defaultValue={deposit?.amount} />
      <SelectField
        name="accountId"
        label={t("deposit.account")}
        defaultValue={deposit?.accountId ?? ""}
        options={[{ value: "", label: t("common.none") }, ...accounts]}
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          name="interestRate"
          label={t("deposit.interestRate")}
          type="number"
          step="0.01"
          required={false}
          defaultValue={deposit?.interestRate ?? undefined}
        />
        <TextField
          name="receivedDate"
          label={t("deposit.receivedDate")}
          type="date"
          required={false}
          defaultValue={iso(deposit?.receivedDate)}
        />
      </div>
      <TextField
        name="returnedDate"
        label={t("deposit.returnedDate")}
        type="date"
        required={false}
        defaultValue={iso(deposit?.returnedDate)}
      />
    </CrudDialog>
  );
}

/** Kaution als Sollstellung anlegen: Einmalzahlung oder Raten (§ 551 Abs. 2 BGB). */
export async function DepositChargesDialog({ leaseId }: { leaseId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("deposit.createCharges")} variant="outline" />}
      title={t("deposit.createCharges")}
      action={createDepositCharges}
      submitLabel={t("common.create")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <SelectField
        name="count"
        label={t("deposit.installments")}
        defaultValue="3"
        options={[
          { value: "1", label: t("deposit.installments1") },
          { value: "2", label: t("deposit.installmentsN", { n: 2 }) },
          { value: "3", label: t("deposit.installmentsN", { n: 3 }) },
        ]}
      />
    </CrudDialog>
  );
}

/** Position der Kautionsabrechnung: Abzug oder Einbehalt für die ausstehende NK-Abrechnung. */
export async function DepositDeductionDialog({ depositId }: { depositId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("deposit.addDeduction")} variant="outline" />}
      title={t("deposit.addDeduction")}
      action={addDepositDeduction}
      submitLabel={t("common.add")}
    >
      <input type="hidden" name="depositId" value={depositId} />
      <SelectField
        name="kind"
        label={t("fields.type")}
        defaultValue="ABZUG"
        options={[
          { value: "ABZUG", label: t("depositDeduction.ABZUG") },
          { value: "EINBEHALT", label: t("depositDeduction.EINBEHALT") },
        ]}
      />
      <TextField name="label" label={t("deposit.deductionLabel")} />
      <TextField name="amount" label={t("fields.amount")} type="number" step="0.01" />
    </CrudDialog>
  );
}

// Personenzahl ändert sich im laufenden Vertrag, z. B. Partner zieht ein (#90).
export async function OccupancyDialog({ leaseId }: { leaseId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("leases.occupancyAdd")} variant="outline" />}
      title={t("leases.occupancyAdd")}
      action={addOccupancy}
      submitLabel={t("common.add")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <TextField name="validFrom" label={t("leases.occupancyFrom")} type="date" />
      <TextField name="persons" label={t("leases.personCount")} type="number" step="0.5" />
      <p className="text-xs text-muted-foreground">{t("leases.occupancyHint")}</p>
    </CrudDialog>
  );
}

export async function RenterDialog({ leaseId, persons }: { leaseId: string; persons: Opt[] }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<CreateTrigger label={t("renter.add")} variant="outline" />}
      title={t("renter.add")}
      action={addRenter}
      submitLabel={t("common.add")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      <SelectField name="personId" label={t("leases.selectPerson")} options={persons} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="moveIn" label={t("renter.moveIn")} type="date" required={false} />
        <TextField name="moveOut" label={t("renter.moveOut")} type="date" required={false} />
      </div>
    </CrudDialog>
  );
}

/** Ein-/Auszug eines Mitmieters, wenn er vom Vertrag abweicht. */
export async function RenterDatesDialog({ id, moveIn, moveOut }: { id: string; moveIn: Date | null; moveOut: Date | null }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("renter.editDates")} title={t("renter.editDates")}>
          <Pencil className="size-4" />
        </Button>
      }
      title={t("renter.editDates")}
      action={updateRenter}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={id} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="moveIn" label={t("renter.moveIn")} type="date" required={false} defaultValue={iso(moveIn)} />
        <TextField name="moveOut" label={t("renter.moveOut")} type="date" required={false} defaultValue={iso(moveOut)} />
      </div>
    </CrudDialog>
  );
}

/** Mieterhöhung mit Zustimmung anlegen (#155): Begründung Pflicht, Kappungsgrenze aus dem Objekt. */
export async function RentIncreaseDialog({
  leaseId,
  effectiveGuess,
  capBase,
  capPercent,
  newRent,
  reason,
  triggerLabel,
}: {
  leaseId: string;
  effectiveGuess: string; // Schätzung: Beginn des dritten Monats nach Zugang in ein paar Tagen
  capBase?: number | null;
  capPercent: number;
  newRent?: number | null; // Vorschlag aus dem Mietspiegel (Issue 04)
  reason?: string; // Begründung mit Bezug auf das Mietspiegelfeld
  triggerLabel?: string;
}) {
  const t = await getTranslations();
  return (
    <CrudDialog trigger={<CreateTrigger label={triggerLabel ?? t("rentIncrease.new")} variant="outline" />} title={t("rentIncrease.new")} action={createAdjustment} submitLabel={t("common.create")}>
      <input type="hidden" name="leaseId" value={leaseId} />
      <input type="hidden" name="type" value="ZUSTIMMUNG" />
      <TextField name="newRentCold" label={t("adjustment.newRent")} type="number" step="0.01" defaultValue={newRent ?? undefined} />
      <TextAreaField name="reason" label={t("rentIncrease.reason")} required rows={reason ? 6 : 3} defaultValue={reason} />
      <p className="text-xs text-muted-foreground">{t("rentIncrease.reasonHint")}</p>
      <div className="grid grid-cols-2 gap-4">
        <TextField name="effectiveDate" label={t("rentIncrease.plannedFrom")} type="date" defaultValue={effectiveGuess} />
        <TextField name="capBase" label={t("rentIncrease.capBase", { cap: capPercent })} type="number" step="0.01" required={false} defaultValue={capBase ?? undefined} />
      </div>
      <p className="text-xs text-muted-foreground">{t("rentIncrease.checksHint", { cap: capPercent })}</p>
    </CrudDialog>
  );
}

/** Verlangen per E-Mail (über den Postausgang) oder als Brief-Entwurf (#155). */
export async function RentIncreaseRequestDialog({ id }: { id: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<Button variant="outline" size="sm">{t("rentIncrease.request")}</Button>}
      title={t("rentIncrease.request")}
      action={requestRentIncrease}
      submitLabel={t("rentIncrease.requestSubmit")}
    >
      <input type="hidden" name="id" value={id} />
      <SelectField
        name="channel"
        label={t("rentIncrease.channel")}
        defaultValue="EMAIL"
        options={[
          { value: "EMAIL", label: t("rentIncrease.channelEmail") },
          { value: "LETTER", label: t("rentIncrease.channelLetter") },
        ]}
      />
      <p className="text-xs text-muted-foreground">{t("rentIncrease.requestHint")}</p>
    </CrudDialog>
  );
}

/** Antwort des Mieters bzw. Zugang erfassen (#155). */
export async function RentIncreaseAnswerDialog({ id, receivedAt }: { id: string; receivedAt?: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={<Button variant="outline" size="sm">{t("rentIncrease.answer")}</Button>}
      title={t("rentIncrease.answer")}
      action={answerRentIncreaseAction}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={id} />
      <SelectField
        name="status"
        label={t("leases.status")}
        defaultValue="ZUGESTIMMT"
        options={["ZUGESTIMMT", "ABGELEHNT", "ANGEFRAGT"].map((s) => ({ value: s, label: t(`rentIncrease.state.${s}`) }))}
      />
      <TextField name="receivedAt" label={t("rentIncrease.receivedAt")} type="date" required={false} defaultValue={receivedAt} />
      <p className="text-xs text-muted-foreground">{t("rentIncrease.answerHint")}</p>
    </CrudDialog>
  );
}

type ReductionEdit = { id: string; from: Date; to: Date | null; pct: unknown; amount: unknown; warm: boolean; reason: string | null };

/** Mietminderung: Prozent der Warm- oder Kaltmiete oder fester Monatsbetrag. */
export async function ReductionDialog({ leaseId, reduction }: { leaseId: string; reduction?: ReductionEdit }) {
  const t = await getTranslations();
  const n = (v: unknown) => (v == null ? undefined : String(v));
  return (
    <CrudDialog
      trigger={
        reduction ? (
          <Button variant="ghost" size="icon" aria-label={t("reduction.edit")} data-testid={`reduction-edit-${reduction.id}`}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <CreateTrigger label={t("reduction.add")} variant="outline" testId="reduction-add" />
        )
      }
      title={reduction ? t("reduction.edit") : t("reduction.add")}
      action={saveReduction}
      submitLabel={reduction ? t("common.save") : t("common.add")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      {reduction && <input type="hidden" name="id" value={reduction.id} />}
      <div className="grid grid-cols-2 gap-4">
        <TextField name="from" label={t("reduction.from")} type="date" defaultValue={iso(reduction?.from)} />
        <TextField name="to" label={t("reduction.to")} type="date" required={false} defaultValue={iso(reduction?.to)} />
        <TextField name="pct" label={t("reduction.pct")} type="number" step="0.01" required={false} defaultValue={n(reduction?.pct)} />
        <TextField name="amount" label={t("reduction.amount")} type="number" step="0.01" required={false} defaultValue={n(reduction?.amount)} />
      </div>
      <SelectField
        name="basis"
        label={t("reduction.basis")}
        options={[
          { value: "WARM", label: t("reduction.warm") },
          { value: "COLD", label: t("reduction.cold") },
        ]}
        defaultValue={reduction && !reduction.warm ? "COLD" : "WARM"}
      />
      <TextField name="reason" label={t("reduction.reason")} required={false} defaultValue={reduction?.reason ?? undefined} />
    </CrudDialog>
  );
}

type ResidentEdit = { id: string; personId: string | null; name: string | null; moveIn: Date | null; moveOut: Date | null; note: string | null; counted: boolean };

/** Mitbewohner ohne Vertragspartei-Status; optional Personenstand mitführen. */
export async function ResidentDialog({ leaseId, persons, resident }: { leaseId: string; persons: Opt[]; resident?: ResidentEdit }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        resident ? (
          <Button variant="ghost" size="icon" aria-label={t("resident.edit")} data-testid={`resident-edit-${resident.id}`}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <CreateTrigger label={t("resident.add")} variant="outline" testId="resident-add" />
        )
      }
      title={resident ? t("resident.edit") : t("resident.add")}
      action={saveResident}
      submitLabel={resident ? t("common.save") : t("common.add")}
    >
      <input type="hidden" name="leaseId" value={leaseId} />
      {resident && <input type="hidden" name="id" value={resident.id} />}
      <div className="grid grid-cols-2 gap-4">
        <SelectField name="personId" label={t("resident.person")} options={[{ value: "", label: "–" }, ...persons]} defaultValue={resident?.personId ?? ""} />
        <TextField name="name" label={t("resident.name")} required={false} defaultValue={resident?.name ?? undefined} />
        <TextField name="moveIn" label={t("resident.moveIn")} type="date" required={false} defaultValue={iso(resident?.moveIn)} />
        <TextField name="moveOut" label={t("resident.moveOut")} type="date" required={false} defaultValue={iso(resident?.moveOut)} />
      </div>
      <TextField name="note" label={t("resident.note")} required={false} defaultValue={resident?.note ?? undefined} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="adjustPersons" defaultChecked={resident ? resident.counted : true} className="size-4" data-testid="resident-adjust" />
        {t("resident.adjustPersons")}
      </label>
    </CrudDialog>
  );
}
