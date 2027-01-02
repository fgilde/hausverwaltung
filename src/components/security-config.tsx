"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, LockKeyhole, TriangleAlert } from "lucide-react";
import { updateSecurityConfig, type SecurityState } from "@/server/actions/security";
import { SECURITY_FIELDS, type SecurityConfig as Config, type SecurityField } from "@/lib/security-config";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const SELECT = "h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const LOCK = [0, 5, 10, 15, 20, 50];
const DAYS = [0, 1, 7, 14, 30, 90, 365];

/** Anmeldung, Passwörter und Warnschwellen des Mandanten (#270). */
export function SecurityConfig({ config }: { config: Config }) {
  const t = useTranslations("security");
  const ts = useTranslations("settings");
  const [state, action, pending] = useActionState<SecurityState, FormData>(updateSecurityConfig, {});

  const number = (key: SecurityField) => (
    <div className="space-y-1.5" key={key}>
      <Label htmlFor={key}>{t(key)}</Label>
      <Input id={key} name={key} type="number" required min={SECURITY_FIELDS[key].min} max={SECURITY_FIELDS[key].max} defaultValue={config[key]} aria-invalid={state.invalid === key || undefined} />
    </div>
  );
  const select = (key: SecurityField, values: number[], label: (n: number) => string) => (
    // key mit Wert: React setzt Auswahlfelder nach dem Speichern sonst auf den alten Wert zurück
    <div className="space-y-1.5" key={`${key}-${config[key]}`}>
      <Label htmlFor={key}>{t(key)}</Label>
      <select id={key} name={key} defaultValue={config[key]} className={SELECT}>
        {[...new Set([...values, config[key]])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{label(n)}</option>)}
      </select>
    </div>
  );
  const group = (title: string, fields: React.ReactNode) => (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-medium">{title}</legend>
      <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">{fields}</div>
    </fieldset>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><LockKeyhole className="size-4" /> {t("title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-6 text-sm">
          {group(t("failures"), <>
            {number("loginFreeAttempts")}
            {number("loginWaitSeconds")}
            {number("loginWaitMaxMinutes")}
            {select("loginLockAfter", LOCK, (n) => (n ? t("attempts", { n }) : t("never")))}
          </>)}
          {group(t("access"), <>
            {select("sessionMaxDays", DAYS, (n) => (n ? t("days", { n }) : t("never")))}
            {number("passwordMinLength")}
          </>)}
          {group(t("alerts"), <>
            {number("alertDocuments")}
            {number("alertExports")}
          </>)}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending} data-testid="security-save">{ts("save")}</Button>
            {state.invalid && (
              <span className="flex items-center gap-1.5 text-destructive" role="alert">
                <TriangleAlert className="size-4" /> {t("invalid", { field: t(state.invalid), min: SECURITY_FIELDS[state.invalid].min, max: SECURITY_FIELDS[state.invalid].max })}
              </span>
            )}
            {state.ok && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><Check className="size-4" /> {ts("saved")}</span>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
