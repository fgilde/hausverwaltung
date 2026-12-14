"use client";

import { useEffect, useRef } from "react";

// Konto-Vorgaben (#206): Bei Auswahl eines Kontos im selben Formular Verteilerschlüssel
// und Umlagefähigkeit vorbelegen. Die Felder bleiben danach frei änderbar.
export type AccountDefaultsMap = Record<string, { method: string | null; umlagefaehig: string | null }>;

export function AccountDefaults({ defaults, methodField = "method", umlageField = "umlagefaehig" }: { defaults: AccountDefaultsMap; methodField?: string; umlageField?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    const account = form?.querySelector<HTMLSelectElement>('select[name="account"]');
    if (!form || !account) return;
    const apply = () => {
      const d = defaults[account.value];
      if (!d) return;
      const set = (name: string, v: string | null) => {
        const el = form.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
        if (el && v != null && [...el.options].some((o) => o.value === v)) {
          el.value = v;
          el.dispatchEvent(new Event("change", { bubbles: true }));
        }
      };
      set(methodField, d.method);
      set(umlageField, d.umlagefaehig);
    };
    account.addEventListener("change", apply);
    return () => account.removeEventListener("change", apply);
  }, [defaults, methodField, umlageField]);
  return <span ref={ref} hidden />;
}
