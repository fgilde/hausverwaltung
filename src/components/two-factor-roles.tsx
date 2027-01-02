"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, ShieldCheck, TriangleAlert } from "lucide-react";
import { updateTwoFactorRoles } from "@/server/actions/two-factor";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Rollen, für die die Zwei-Faktor-Anmeldung Pflicht ist (#270). */
export function TwoFactorRoles({ roles, selected, skipLocal }: { roles: { value: string; label: string }[]; selected: string[]; skipLocal: boolean }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState<ActionState, FormData>(updateTwoFactorRoles, {});
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="size-4" /> {t("twoFactor.roles")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {roles.map((r) => (
              <label key={r.value} className="flex items-center gap-2">
                <input type="checkbox" name="roles" value={r.value} defaultChecked={selected.includes(r.value)} className="size-4" data-testid={`two-factor-role-${r.value}`} />
                {r.label}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 border-t pt-3">
            <input type="checkbox" name="skipLocal" defaultChecked={skipLocal} className="size-4" data-testid="two-factor-skip-local" />
            {t("twoFactor.skipLocal")}
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending} data-testid="two-factor-roles-save">{t("settings.save")}</Button>
            {state.error && <span className="flex items-center gap-1.5 text-destructive"><TriangleAlert className="size-4" /> {state.error}</span>}
            {state.ok && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><Check className="size-4" /> {t("settings.saved")}</span>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
