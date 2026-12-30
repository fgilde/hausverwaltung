"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, FileText, TriangleAlert } from "lucide-react";
import { updateLetterhead } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";

/** Briefkopf und Fuß aller Briefe (Abrechnung, Mahnung, Mieterhöhung, Serienbrief). */
export function LetterheadConfig({ letterFooter, letterHideSender }: { letterFooter: string | null; letterHideSender: boolean }) {
  const t = useTranslations("statements");
  const ts = useTranslations("settings");
  const [state, action, pending] = useActionState<ActionState, FormData>(updateLetterhead, {});
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FileText className="size-4" /> {ts("letterhead")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3" data-testid="letterhead-config">
          <div className="space-y-1.5">
            <Label htmlFor="letterFooter">{t("letterFooter")}</Label>
            <textarea id="letterFooter" name="letterFooter" rows={2} defaultValue={letterFooter ?? ""} placeholder={t("letterFooterPlaceholder")} className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="letterHideSender" defaultChecked={letterHideSender} className="size-4" />
            {t("letterHideSender")}
          </label>
          <div className="flex items-center gap-3">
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
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
