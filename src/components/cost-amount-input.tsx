"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { setCostAmount } from "@/server/actions/costs";
import { cn } from "@/lib/utils";

/** Betrag direkt in der Tabelle ändern (#290): speichert beim Verlassen des Feldes oder mit Enter. */
export function CostAmountInput({ id, amount, label }: { id: string; amount: number; label: string }) {
  const t = useTranslations("common");
  const [value, setValue] = useState(amount ? amount.toFixed(2) : "");
  const saved = useRef(value);
  const [pending, start] = useTransition();
  const save = () => {
    if (value === saved.current) return;
    start(async () => {
      const r = await setCostAmount(id, value);
      if (r.error) {
        toast.error(r.error);
        setValue(saved.current);
      } else {
        saved.current = value;
        toast.success(t("saved"));
      }
    });
  };
  return (
    <Input
      type="number" step="0.01" value={value} disabled={pending} aria-label={label} placeholder="0,00"
      onChange={(e) => setValue(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
      className={cn("ml-auto h-8 w-28 text-right tabular-nums", value && "border-transparent hover:border-input")}
    />
  );
}
