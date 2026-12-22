"use client";

import { useEffect, useRef } from "react";
import type { KeyDefault } from "@/lib/cost-account";

// Konto-Vorgaben (#206): Bei Auswahl eines Kontos im selben Formular Schlüssel, zweiten Schlüssel,
// Umlagefähigkeit und § 35a vorbelegen. Die Felder bleiben danach frei änderbar.
export type AccountDefaultsMap = Record<string, Partial<KeyDefault>>;

export function AccountDefaults({ defaults, methodField = "method", umlageField = "umlagefaehig" }: { defaults: AccountDefaultsMap; methodField?: string; umlageField?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    const account = form?.querySelector<HTMLSelectElement>('select[name="account"]');
    if (!form || !account) return;
    const apply = () => {
      const d = defaults[account.value];
      if (!d) return;
      const set = (name: string, v: string | null | undefined) => {
        const el = form.querySelector<HTMLSelectElement | HTMLInputElement>(`[name="${name}"]`);
        if (!el || v == null) return;
        if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === v)) return;
        el.value = v;
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      set(methodField, d.method);
      set(umlageField, d.umlagefaehig);
      if (d.method !== undefined) {
        set("method2", d.method2 ?? "");
        set("share1Pct", d.share1Pct ?? "");
      }
      if (d.s35aKind !== undefined) {
        set("s35aKind", d.s35aKind ?? "");
        set("s35aPct", d.s35aPct ?? "");
        // Arbeitskosten aus dem Anteil, wenn der Betrag schon da ist
        const amount = Number(form.querySelector<HTMLInputElement>('[name="amount"]')?.value.replace(",", "."));
        const pct = d.s35aPct == null ? null : Number(d.s35aPct);
        set("s35aAmount", d.s35aKind && pct != null && pct < 100 && Number.isFinite(amount) && amount ? (Math.round(Math.abs(amount) * pct) / 100).toFixed(2) : "");
      }
    };
    account.addEventListener("change", apply);
    return () => account.removeEventListener("change", apply);
  }, [defaults, methodField, umlageField]);
  return <span ref={ref} hidden />;
}
