"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Neue Mieter direkt im Vertragsdialog anlegen (#156): je Zeile Vor-/Nachname, E-Mail, Telefon.
 * Felder newPerson.* als Mehrfachfelder; der Server legt die Personen an und hängt sie an den Vertrag.
 */
export function NewPersonRows() {
  const t = useTranslations();
  const [rows, setRows] = useState<number[]>([]);
  const [next, setNext] = useState(0);
  return (
    <div className="space-y-2">
      {rows.map((id) => (
        <div key={id} className="space-y-2 rounded-lg border border-input p-2">
          <div className="flex items-center justify-between">
            <Label>{t("leases.newPerson")}</Label>
            <Button type="button" variant="ghost" size="icon" aria-label={t("common.delete")} onClick={() => setRows((r) => r.filter((x) => x !== id))}>
              <X className="size-4" />
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input name="newPerson.firstName" placeholder={t("fields.firstName")} aria-label={t("fields.firstName")} required />
            <Input name="newPerson.lastName" placeholder={t("fields.lastName")} aria-label={t("fields.lastName")} required />
            <Input name="newPerson.email" type="email" placeholder={t("fields.email")} aria-label={t("fields.email")} />
            <Input name="newPerson.phone" placeholder={t("fields.phone")} aria-label={t("fields.phone")} />
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => { setRows((r) => [...r, next]); setNext((n) => n + 1); }}>
        <Plus className="size-4" />
        {t("leases.newPerson")}
      </Button>
    </div>
  );
}
