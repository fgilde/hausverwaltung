"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Opt = { value: string; label: string };
type Part = { account: string; unitId: string; amount: string };
const FIELD = "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

/** Konto und erwarteter Betrag einer Regel; mit weiteren Zeilen wird der Betrag aufgeteilt. */
export function RuleParts({ accounts, units, initial }: { accounts: Opt[]; units: Opt[]; initial: Part[] }) {
  const t = useTranslations();
  const [parts, setParts] = useState(initial);
  const set = (i: number, x: Partial<Part>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...x } : p)));
  return (
    <div className="space-y-2" data-testid="rule-parts">
      <input type="hidden" name="parts" value={JSON.stringify(parts)} />
      <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_2rem] items-center gap-2 text-sm font-medium">
        <span>{t("costAccounts.account")}</span>
        <span>{t("review.unit")}</span>
        <span>{t("expenseRule.expectedAmount")}</span>
      </div>
      {parts.map((p, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_2rem] items-center gap-2">
          <select aria-label={t("costAccounts.account")} name={i ? `account_${i}` : "account"} value={p.account} onChange={(e) => set(i, { account: e.target.value })} className={FIELD}>
            {accounts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select aria-label={t("review.unit")} name={`unit_${i}`} value={p.unitId} onChange={(e) => set(i, { unitId: e.target.value })} className={FIELD}>
            <option value="">{t("review.wholeProperty")}</option>
            {units.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <input
            aria-label={t("expenseRule.expectedAmount")} name={i ? `amount_${i}` : "expectedAmount"} value={p.amount} required={parts.length > 1} inputMode="decimal"
            onChange={(e) => set(i, { amount: e.target.value })} className={`${FIELD} text-right tabular-nums`}
          />
          {parts.length > 1 && (
            <Button type="button" size="icon" variant="ghost" aria-label={t("common.delete")} onClick={() => setParts(parts.filter((_, j) => j !== i))}>
              <X className="size-4" />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" size="sm" variant="ghost" onClick={() => setParts([...parts, { account: parts[0].account, unitId: "", amount: "" }])} data-testid="rule-split">
        <Plus className="size-4" />
        {t(parts.length > 1 ? "review.addLine" : "review.split")}
      </Button>
    </div>
  );
}
