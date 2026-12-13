"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, TriangleAlert, SplitSquareHorizontal } from "lucide-react";
import { updatePartialConfig } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Cfg = { partialAuto: boolean; partialNkFirst: boolean; partialArrearsFirst: boolean; partialOverpayToNk: boolean };

/** Teil- und Überzahlungen beim Bankabgleich automatisch verteilen (Issue 02). */
export function PartialPaymentConfig({ cfg }: { cfg: Cfg }) {
  const t = useTranslations("partialPay");
  const [state, action, pending] = useActionState<ActionState, FormData>(updatePartialConfig, {});
  const [on, setOn] = useState(cfg.partialAuto);
  const radio = "size-4";
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <SplitSquareHorizontal className="size-4" /> {t("title")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" name="partialAuto" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4" />
            {t("enable")}
          </label>
          <fieldset disabled={!on} className="space-y-3 disabled:opacity-50">
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">{t("order")}</div>
              <label className="flex items-center gap-2">
                <input type="radio" name="order" value="RENT" defaultChecked={!cfg.partialNkFirst} className={radio} /> {t("rentFirst")}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="order" value="NK" defaultChecked={cfg.partialNkFirst} className={radio} /> {t("nkFirst")}
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="partialArrearsFirst" defaultChecked={cfg.partialArrearsFirst} className="size-4" /> {t("arrearsFirst")}
            </label>
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">{t("overpay")}</div>
              <label className="flex items-center gap-2">
                <input type="radio" name="overpay" value="NK" defaultChecked={cfg.partialOverpayToNk} className={radio} /> {t("overpayNk")}
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="overpay" value="NONE" defaultChecked={!cfg.partialOverpayToNk} className={radio} /> {t("overpayNone")}
              </label>
            </div>
          </fieldset>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>{t("save")}</Button>
            {state.error && (
              <span className="flex items-center gap-1.5 text-destructive">
                <TriangleAlert className="size-4" /> {state.error}
              </span>
            )}
            {state.ok && (
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" /> {t("saved")}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
