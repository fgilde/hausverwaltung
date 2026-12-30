"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, TriangleAlert } from "lucide-react";
import { updateTenantName } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function TenantNameForm({ name, email, address, phone, creditorId, editable }: { name: string; email: string; address: string; phone: string; creditorId: string; editable: boolean }) {
  const t = useTranslations("settings");
  const [state, action, pending] = useActionState<ActionState, FormData>(updateTenantName, {});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("tenant")}</CardTitle>
      </CardHeader>
      <CardContent>
        {editable ? (
          <form action={action} className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1 space-y-1.5">
              <Label htmlFor="tenantName">{t("tenantName")}</Label>
              <Input id="tenantName" name="name" defaultValue={name} required />
            </div>
            <div className="min-w-56 flex-[2] space-y-1.5">
              <Label htmlFor="tenantAddress">{t("tenantAddress")}</Label>
              <Input id="tenantAddress" name="address" defaultValue={address} placeholder={t("tenantAddressPlaceholder")} />
            </div>
            <div className="min-w-44 flex-1 space-y-1.5">
              <Label htmlFor="tenantPhone">{t("tenantPhone")}</Label>
              <Input id="tenantPhone" name="phone" type="tel" defaultValue={phone} placeholder={t("tenantPhonePlaceholder")} />
            </div>
            <div className="min-w-56 flex-1 space-y-1.5">
              <Label htmlFor="tenantEmail">{t("tenantEmail")}</Label>
              <Input id="tenantEmail" name="email" type="email" defaultValue={email} placeholder={t("tenantEmailPlaceholder")} />
            </div>
            <div className="min-w-56 flex-1 space-y-1.5">
              <Label htmlFor="sepaCreditorId">{t("sepaCreditorId")}</Label>
              <Input id="sepaCreditorId" name="sepaCreditorId" defaultValue={creditorId} maxLength={40} />
            </div>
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
          </form>
        ) : (
          <div>
            <div className="text-lg font-medium">{name}</div>
            {address && <div className="text-sm text-muted-foreground">{address}</div>}
            {phone && <div className="text-sm text-muted-foreground">{phone}</div>}
            {email && <div className="text-sm text-muted-foreground">{email}</div>}
          </div>
        )}
        {editable && <p className="mt-2 text-xs text-muted-foreground">{t("tenantAddressHint")}</p>}
      </CardContent>
    </Card>
  );
}
