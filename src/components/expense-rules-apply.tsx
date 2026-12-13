"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Play } from "lucide-react";
import { applyExpenseRulesNow } from "@/server/actions/expense-rules";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";

/** Regeln auf bisherige, noch nicht zugeordnete Ausgänge anwenden und die Anzahl melden. */
export function ApplyExpenseRulesButton() {
  const t = useTranslations("expenseRule");
  const [state, action, pending] = useActionState<ActionState, FormData>(applyExpenseRulesNow, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        <Play className="size-4" />
        {t("applyNow")}
      </Button>
      {state.ok && <span className="text-xs text-muted-foreground" data-testid="rules-applied">{t("applied", { n: Number(state.info ?? 0) })}</span>}
    </form>
  );
}
