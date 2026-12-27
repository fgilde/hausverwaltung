"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, Flag, TriangleAlert } from "lucide-react";
import { updateReviewConfig } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { FLAG_DAYS_MAX } from "@/lib/flag-due";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

/** Standardfrist für Umsätze „Zur Prüfung“. */
export function ReviewConfig({ flagDays }: { flagDays: number }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<ActionState, FormData>(updateReviewConfig, {});
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Flag className="size-4" /> {t("review.title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3 text-sm">
          <label className="grid gap-1">
            {t("review.flagDays")}
            <Input type="number" name="flagDays" min={1} max={FLAG_DAYS_MAX} required defaultValue={flagDays} className="w-28" data-testid="review-flag-days" />
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending} data-testid="review-config-save">{t("settings.save")}</Button>
            {state.error && (
              <span className="flex items-center gap-1.5 text-destructive">
                <TriangleAlert className="size-4" /> {state.error}
              </span>
            )}
            {state.ok && (
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" /> {t("settings.saved")}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
