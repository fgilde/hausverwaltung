import { History, Pencil, Plus, Users } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import { KeyInputs, type KeyInputValues } from "@/components/key-inputs";
import { addKeyValue, deleteKeyValue, saveAllocationKey, saveKeySetting } from "@/server/actions/allocation-keys";
import { addOccupancy, deleteOccupancy } from "@/server/actions/leases";
import { date } from "@/lib/format";

/** Zahl mit fester Nachkommazahl, z. B. Schlüsselwerte. */
export const fixed = (v: number, locale: string, digits: number) =>
  new Intl.NumberFormat(locale === "pt-BR" || locale === "cs" ? locale : locale === "en" ? "en-GB" : "de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

const today = () => new Date().toISOString().slice(0, 10);

/** Eigenen Schlüssel anlegen bzw. umbenennen. */
export async function KeyDialog({ propertyId, value }: { propertyId: string; value?: { id: string; name: string; unitLabel: string | null; decimals: number } }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        value ? (
          <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
            <Pencil className="size-4" />
          </Button>
        ) : (
          <Button size="sm" data-testid="key-add">
            <Plus className="size-4" />
            {t("allocKeys.add")}
          </Button>
        )
      }
      title={value ? t("allocKeys.edit") : t("allocKeys.add")}
      action={saveAllocationKey}
      submitLabel={value ? t("common.save") : t("common.create")}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {value && <input type="hidden" name="id" value={value.id} />}
      <TextField name="name" label={t("allocKeys.name")} defaultValue={value?.name} />
      <div className="grid grid-cols-2 gap-3">
        <TextField name="unitLabel" label={t("allocKeys.unitLabel")} required={false} defaultValue={value?.unitLabel ?? undefined} />
        <TextField name="decimals" label={t("allocKeys.decimals")} type="number" required={false} defaultValue={value?.decimals ?? 2} />
      </div>
    </CrudDialog>
  );
}

type Hist = { id: string; validFrom: Date; value: number; note: string | null };

/** Wert eines eigenen Schlüssels für eine Einheit: Verlauf und neuer Wert ab Datum. */
export async function KeyValueDialog({
  keyId, unitId, title, history, current, decimals, df, locale,
}: { keyId: string; unitId: string; title: string; history: Hist[]; current: number | null; decimals: number; df: string; locale: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <button type="button" className="w-full text-right tabular-nums underline-offset-2 hover:underline" data-testid={`keyval-${keyId}-${unitId}`}>
          {current == null ? "–" : fixed(current, locale, decimals)}
        </button>
      }
      title={title}
      action={addKeyValue}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="keyId" value={keyId} />
      <input type="hidden" name="unitId" value={unitId} />
      <HistoryList rows={history.map((h) => ({ id: h.id, from: h.validFrom, text: fixed(h.value, locale, decimals), note: h.note }))} remove={deleteKeyValue} df={df} />
      <div className="grid grid-cols-2 gap-3">
        <TextField name="validFrom" label={t("allocKeys.validFrom")} type="date" defaultValue={today()} />
        <TextField name="value" label={t("allocKeys.value")} type="number" step="any" />
      </div>
      <TextField name="note" label={t("allocKeys.note")} required={false} />
    </CrudDialog>
  );
}

/** Personenzahl des laufenden Vertrags: Verlauf und Änderung ab Datum. */
export async function PersonsDialog({
  lease, current, title, df,
}: {
  lease: { id: string; startDate: Date; personCount: number; occupancies: { id: string; validFrom: Date; persons: number; note: string | null }[] };
  current: number | null;
  title: string;
  df: string;
}) {
  const t = await getTranslations();
  const rows = [
    { id: "", from: lease.startDate, text: String(lease.personCount), note: t("allocKeys.leaseStart") },
    ...lease.occupancies.map((o) => ({ id: o.id, from: o.validFrom, text: String(o.persons), note: o.note })),
  ];
  return (
    <CrudDialog
      trigger={
        <button type="button" className="inline-flex w-full items-center justify-end gap-1 tabular-nums underline-offset-2 hover:underline" data-testid={`persons-${lease.id}`}>
          <Users className="size-3 text-muted-foreground" />
          {current ?? "–"}
        </button>
      }
      title={title}
      action={addOccupancy}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="leaseId" value={lease.id} />
      <HistoryList rows={rows} remove={deleteOccupancy} df={df} />
      <div className="grid grid-cols-2 gap-3">
        <TextField name="validFrom" label={t("allocKeys.validFrom")} type="date" defaultValue={today()} />
        <TextField name="persons" label={t("leases.personCount")} type="number" step="0.5" />
      </div>
      <TextField name="note" label={t("allocKeys.note")} required={false} />
    </CrudDialog>
  );
}

async function HistoryList({ rows, remove, df }: { rows: { id: string; from: Date; text: string; note: string | null }[]; remove: (fd: FormData) => Promise<void>; df: string }) {
  const t = await getTranslations();
  if (!rows.length) return null;
  return (
    <div className="rounded-lg border">
      <div className="flex items-center gap-1.5 border-b px-2 py-1 text-xs font-medium text-muted-foreground">
        <History className="size-3" />
        {t("allocKeys.history")}
      </div>
      <ul className="max-h-48 divide-y overflow-y-auto text-sm">
        {[...rows].sort((a, b) => b.from.getTime() - a.from.getTime()).map((r) => (
          <li key={r.id || r.from.toISOString()} className="flex items-center gap-2 px-2 py-1">
            <span className="w-24 shrink-0 tabular-nums">{date(r.from, df)}</span>
            <span className="w-16 shrink-0 text-right font-medium tabular-nums">{r.text}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.note}</span>
            {r.id && <DeleteButton action={remove} id={r.id} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Schlüssel eines Kontos in diesem Objekt (übersteuert den Kontenplan). */
export async function KeySettingDialog({
  propertyId, choice, title, keys, value, overridden,
}: { propertyId: string; choice: string; title: string; keys: { id: string; name: string }[]; value: KeyInputValues; overridden: boolean }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-testid={`keyset-${choice}`}>
          <Pencil className="size-4" />
        </Button>
      }
      title={title}
      action={saveKeySetting}
      submitLabel={t("common.save")}
      extraActions={
        overridden ? (
          <Button type="submit" variant="outline" name="intent" value="reset">
            {t("allocKeys.reset")}
          </Button>
        ) : undefined
      }
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="account" value={choice} />
      <KeyInputs keys={keys} value={value} />
    </CrudDialog>
  );
}
