"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { logout } from "@/server/actions/account";
import {
  disableTwoFactor, enableTwoFactor, renewRecoveryCodes, startTwoFactor, type TwoFactorError, type TwoFactorSetup, type TwoFactorState,
} from "@/server/actions/two-factor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const ERRORS = { password: "errPassword", code: "errCode", blocked: "errBlocked", expired: "errExpired" } as const satisfies Record<TwoFactorError, string>;

/** Zwei-Faktor-Anmeldung des eigenen Kontos: einrichten, Notfallcodes, ausschalten (#270). */
export function TwoFactor({ enabled, codesLeft, required }: { enabled: boolean; codesLeft: number; required: boolean }) {
  const t = useTranslations("twoFactor");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [mode, setMode] = useState<"disable" | "renew" | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [starting, start] = useTransition();
  const [forced] = useState(required); // nach der Einrichtung ist required schon wieder aus

  const done = (s: TwoFactorState) => {
    setSetup(null);
    setMode(null);
    setCodes(s.codes ?? null);
    router.refresh();
  };

  if (codes) return <Codes codes={codes} onDone={() => { setCodes(null); if (forced) router.replace("/"); }} />;

  if (setup) {
    return (
      <Confirm key="enable" action={enableTwoFactor} label={t("code")} submit={t("enable")} onDone={done} onCancel={() => setSetup(null)}>
        <input type="hidden" name="setup" value={setup.setup} />
        <p className="text-center text-sm">{t("scan")}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={setup.qr} alt={t("scan")} width={240} height={240} className="mx-auto rounded-lg bg-white" data-testid="two-factor-qr" />
        <p className="text-center text-xs text-muted-foreground">
          {t("key")}: <code className="break-all" data-testid="two-factor-secret">{setup.secret}</code>
        </p>
      </Confirm>
    );
  }

  if (mode) {
    return (
      <Confirm key={mode} action={mode === "disable" ? disableTwoFactor : renewRecoveryCodes} label={t("codeOrRecovery")} submit={t(mode)} onDone={done} onCancel={() => setMode(null)} />
    );
  }

  return (
    <div className="space-y-3 text-sm">
      {enabled ? (
        <>
          <div className="text-center" data-testid="two-factor-on">
            <p className="flex items-center justify-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400"><ShieldCheck className="size-4" /> {t("on")}</p>
            <p className="text-muted-foreground">{t("codesLeft", { count: codesLeft })}</p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setMode("renew")} data-testid="two-factor-renew">{t("renew")}</Button>
          <Button variant="outline" className="w-full" onClick={() => setMode("disable")} data-testid="two-factor-disable">{t("disable")}</Button>
        </>
      ) : (
        <>
          <p className="text-center text-muted-foreground">{t(required ? "required" : "off")}</p>
          <Button className="w-full" disabled={starting} onClick={() => start(async () => setSetup(await startTwoFactor()))} data-testid="two-factor-start">
            {starting && <Loader2 className="size-4 animate-spin" />}
            {t("setup")}
          </Button>
        </>
      )}
      {required
        ? <Button variant="ghost" className="w-full" onClick={() => startTransition(() => logout(locale))}>{tc("logout")}</Button>
        : <Button variant="ghost" className="w-full" onClick={() => router.push("/")}>{t("back")}</Button>}
    </div>
  );
}

function Confirm({ action, label, submit, onDone, onCancel, children }: {
  action: (p: TwoFactorState, fd: FormData) => Promise<TwoFactorState>;
  label: string;
  submit: string;
  onDone: (s: TwoFactorState) => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const t = useTranslations("twoFactor");
  const [state, run, pending] = useActionState<TwoFactorState, FormData>(async (p, fd) => {
    const res = await action(p, fd);
    if (res.ok) onDone(res);
    return res;
  }, {});
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      {children}
      <div className="space-y-2">
        <Label htmlFor="two-factor-code">{label}</Label>
        <Input id="two-factor-code" name="code" autoComplete="one-time-code" maxLength={20} required autoFocus />
      </div>
      <div className="space-y-2">
        <Label htmlFor="two-factor-password">{t("password")}</Label>
        <Input id="two-factor-password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {state.error && <p className="text-sm text-destructive" role="alert">{t(ERRORS[state.error])}</p>}
      <Button type="submit" className="w-full" disabled={pending} data-testid="two-factor-submit">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {submit}
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>{t("cancel")}</Button>
    </form>
  );
}

function Codes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useTranslations("twoFactor");
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4 text-sm" data-testid="two-factor-codes">
      <div className="text-center">
        <p className="font-medium">{t("codesTitle")}</p>
        <p className="text-muted-foreground">{t("codesOnce")}</p>
      </div>
      <ul className="grid grid-cols-2 gap-2 rounded-lg border p-3 text-center font-mono">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <Button variant="outline" className="w-full" onClick={() => navigator.clipboard?.writeText(codes.join("\n")).then(() => setCopied(true), () => null)}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {t("copy")}
      </Button>
      <Button className="w-full" onClick={onDone} data-testid="two-factor-done">{t("done")}</Button>
    </div>
  );
}
