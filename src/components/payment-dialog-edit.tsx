"use client";

import { useState } from "react";
import { Pencil, Paperclip } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { updatePaymentDetails } from "@/server/actions/finances";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextAreaField } from "@/components/form-fields";
import { money } from "@/lib/format";

type Doc = { id: string; name: string };
/** Sollstellung als Ziel; open = noch offener Betrag ohne diese Buchung */
export type ChargeTarget = { value: string; label: string; open: number };

const cents = (n: number) => Math.round(n * 100) / 100;

// Kontobewegung bearbeiten (#23): Notiz, Belege und Zuordnung zu einer oder mehreren Sollstellungen (#106).
export function PaymentEditDialog({
  payment,
  documents,
  charges,
  currency = "EUR",
}: {
  /** total = Betrag laut Bank (Original + Teilbuchungen); allocations = bisherige Zuordnungen */
  payment: { id: string; note: string | null; documentIds: string[]; total: number; allocations: { chargeId: string; amount: number }[] };
  documents: Doc[];
  /** Sollstellungen zur Auswahl, nur bei Eingängen */
  charges?: ChargeTarget[];
  currency?: string;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const fmt = (n: number) => money(n, locale, currency);
  const initial = () => Object.fromEntries(payment.allocations.map((a) => [a.chargeId, String(a.amount)]));
  const [alloc, setAlloc] = useState<Record<string, string>>(initial);
  const num = (s: string | undefined) => Number(String(s ?? "").replace(",", ".")) || 0;
  const assigned = cents(Object.values(alloc).reduce((s, v) => s + num(v), 0));
  const rest = cents(payment.total - assigned);

  const toggle = (c: ChargeTarget, on: boolean) =>
    setAlloc((prev) => {
      const next = { ...prev };
      if (!on) {
        delete next[c.value];
        return next;
      }
      const left = cents(payment.total - Object.values(prev).reduce((s, v) => s + num(v), 0));
      next[c.value] = String(Math.max(0, Math.min(c.open, left)));
      return next;
    });

  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")} data-row-edit="">
          <Pencil className="size-4" />
        </Button>
      }
      title={t("finances.editTransaction")}
      action={updatePaymentDetails}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={payment.id} />
      {charges && (
        <fieldset className="min-w-0 space-y-2 rounded-lg border p-2">
          <input type="hidden" name="assign" value="1" />
          <legend className="px-1 text-sm font-medium">{t("finances.assignCharges")}</legend>
          {charges.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("finances.noOpenCharges")}</p>
          ) : (
            <div className="max-h-60 space-y-1 overflow-auto">
              {charges.map((c) => {
                const on = c.value in alloc;
                return (
                  <div key={c.value} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={on}
                      onChange={(e) => toggle(c, e.target.checked)}
                      aria-label={c.label}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words">{c.label}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("finances.openAmount")}: {fmt(c.open)}
                      </span>
                    </span>
                    {on && (
                      <input
                        name={`alloc.${c.value}`}
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={alloc[c.value]}
                        onChange={(e) => setAlloc((p) => ({ ...p, [c.value]: e.target.value }))}
                        className="h-8 w-28 rounded-lg border border-input bg-transparent px-2 text-right text-sm dark:bg-input/30"
                        aria-label={t("finances.assignedAmount")}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <p className={`text-xs ${rest < 0 ? "text-destructive" : "text-muted-foreground"}`}>
            {t("finances.assignedSum")}: {fmt(assigned)} / {fmt(payment.total)} · {t("finances.remaining")}: {fmt(rest)}
          </p>
          <p className="text-xs text-muted-foreground">{t("finances.assignHint")}</p>
        </fieldset>
      )}
      <TextAreaField name="note" label={t("finances.note")} defaultValue={payment.note ?? undefined} />
      {documents.length > 0 && (
        <div className="space-y-1.5">
          <label className="flex items-center gap-1.5 text-sm font-medium">
            <Paperclip className="size-4" /> {t("finances.linkedDocuments")}
          </label>
          <div className="max-h-40 space-y-1 overflow-auto rounded-lg border p-2">
            {documents.map((d) => (
              <label key={d.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
                <input
                  type="checkbox"
                  name="documentIds"
                  value={d.id}
                  defaultChecked={payment.documentIds.includes(d.id)}
                  className="size-4"
                />
                <span className="truncate">{d.name}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </CrudDialog>
  );
}
