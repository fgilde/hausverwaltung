"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, TriangleAlert, Percent } from "lucide-react";
import { updateStatementDefaults } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DEFAULT_TEXT_CREDIT, DEFAULT_TEXT_DUE, STATEMENT_PLACEHOLDERS } from "@/lib/statement-text";

const area = "w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm";

export function StatementDefaults({
  heatingConsumptionPct, splitRentCharges, autoCharges, paidPrepayments, statementTextDue, statementTextCredit, letterFooter, letterHideSender,
}: {
  heatingConsumptionPct: number | null; splitRentCharges: boolean; autoCharges: boolean; paidPrepayments: boolean;
  statementTextDue: string | null; statementTextCredit: string | null; letterFooter: string | null; letterHideSender: boolean;
}) {
  const t = useTranslations("statements");
  const [state, action, pending] = useActionState<ActionState, FormData>(updateStatementDefaults, {});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Percent className="size-4" /> {t("defaultsTitle")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("heatingShareHint")}</p>
      </CardHeader>
      <CardContent>
        <form action={action} className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="heatingConsumptionPct">{t("heatingShare")}</Label>
            <Input
              id="heatingConsumptionPct"
              name="heatingConsumptionPct"
              type="number"
              min={0}
              max={100}
              defaultValue={heatingConsumptionPct ?? ""}
              placeholder="70"
              className="w-28"
            />
          </div>
          <label className="flex h-9 items-center gap-2 text-sm" title={t("splitChargesHint")}>
            <input type="checkbox" name="splitRentCharges" defaultChecked={splitRentCharges} className="size-4" />
            {t("splitCharges")}
          </label>
          <label className="flex h-9 items-center gap-2 text-sm" title={t("autoChargesHint")}>
            <input type="checkbox" name="autoCharges" defaultChecked={autoCharges} className="size-4" />
            {t("autoCharges")}
          </label>
          <label className="flex h-9 items-center gap-2 text-sm" title={t("paidPrepaymentsHint")}>
            <input type="checkbox" name="paidPrepayments" defaultChecked={paidPrepayments} className="size-4" />
            {t("paidPrepayments")}
          </label>
          {/* Einzelabrechnung (#122): Zahlungstext je Ergebnis, Pflichtangaben im Brieffuß */}
          <div className="grid w-full gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="statementTextDue">{t("textDue")}</Label>
              <textarea id="statementTextDue" name="statementTextDue" rows={3} defaultValue={statementTextDue ?? ""} placeholder={DEFAULT_TEXT_DUE} className={area} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="statementTextCredit">{t("textCredit")}</Label>
              <textarea id="statementTextCredit" name="statementTextCredit" rows={3} defaultValue={statementTextCredit ?? ""} placeholder={DEFAULT_TEXT_CREDIT} className={area} />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              {t("textHint")} {STATEMENT_PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}
            </p>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="letterFooter">{t("letterFooter")}</Label>
              <textarea id="letterFooter" name="letterFooter" rows={2} defaultValue={letterFooter ?? ""} placeholder={t("letterFooterPlaceholder")} className={area} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="letterHideSender" defaultChecked={letterHideSender} className="size-4" />
                {t("letterHideSender")}
              </label>
            </div>
          </div>
          <Button type="submit" disabled={pending}>{t("save")}</Button>
          {state.error && (
            <span className="flex items-center gap-1.5 text-sm text-destructive">
              <TriangleAlert className="size-4" /> {state.error}
            </span>
          )}
          {state.ok && (
            <span className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
              <Check className="size-4" /> {t("saved")}
            </span>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
