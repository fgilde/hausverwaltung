"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { useTranslations } from "next-intl";
import { Loader2, Check, Eye, EyeOff } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm({
  initialEmail = "",
  tenantName,
  next,
  ssoEnabled = false,
  ssoName = "SSO",
  passwordLogin = true,
  autoSso = false,
}: {
  initialEmail?: string;
  tenantName?: string;
  /** Ziel nach der Anmeldung statt der Startseite (vom Server geprüfter Pfad) */
  next?: string;
  ssoEnabled?: boolean;
  ssoName?: string;
  /** false: nur SSO (AUTH_PASSWORD_LOGIN=false, #101) */
  passwordLogin?: boolean;
  /** sofort zum Identity Provider weiterleiten (OIDC_AUTO_LOGIN, #101) */
  autoSso?: boolean;
}) {
  const t = useTranslations("login");
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | false>(false);
  const [loading, setLoading] = useState(false);
  const [ok, setOk] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");

  useEffect(() => {
    if (autoSso) void signIn("oidc", { callbackUrl: "/" });
  }, [autoSso]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(false);
    const res = await signIn("credentials", { email, password, ...(step === "code" ? { code } : {}), redirect: false });
    if (res?.error) {
      if (res.code === "totp_required") setStep("code");
      else {
        const wait = Number(/^wait_(\d+)$/.exec(res.code ?? "")?.[1]);
        setError(wait ? (wait > 90 ? t("waitMinutes", { n: Math.ceil(wait / 60) }) : t("waitSeconds", { n: wait }))
          : res.code === "locked" ? t("locked") : res.code === "totp_wrong" ? t("codeWrong") : t("error"));
      }
      setCode("");
      setLoading(false);
    } else {
      setOk(true);
      setTimeout(() => router.replace(next ?? "/"), 950);
    }
  }

  return (
    <>
      <form
        onSubmit={onSubmit}
        className={`space-y-4 transition-all duration-500 ${ok ? "-translate-x-6 opacity-0" : ""}`}
      >
        {step === "code" && (
          <>
            <div className="space-y-2">
              <Label htmlFor="code">{t("code")}</Label>
              <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" maxLength={20} required autoFocus />
            </div>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="size-4 animate-spin" />}
              {t("submit")}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => { setStep("password"); setError(false); }}>{t("back")}</Button>
          </>
        )}
        {step === "password" && passwordLogin && (
          <>
            <div className="space-y-2">
              <Label htmlFor="email">{t("email")}</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">{t("password")}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted-foreground hover:text-foreground"
                  aria-label={showPw ? t("hidePassword") : t("showPassword")}
                  title={showPw ? t("hidePassword") : t("showPassword")}
                >
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading && <Loader2 className="size-4 animate-spin" />}
              {t("submit")}
            </Button>
          </>
        )}
        {step === "password" && ssoEnabled && (
          <>
            {passwordLogin && (
              <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />{t("or")}<span className="h-px flex-1 bg-border" />
              </div>
            )}
            <Button
              type="button"
              variant={passwordLogin ? "outline" : "default"}
              className="w-full"
              disabled={autoSso}
              onClick={() => signIn("oidc", { callbackUrl: "/" })}
            >
              {autoSso && <Loader2 className="size-4 animate-spin" />}
              {t("ssoSubmit", { provider: ssoName })}
            </Button>
          </>
        )}
      </form>

      {/* Erfolgs-Animation */}
      {ok && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/85 backdrop-blur-md animate-in fade-in duration-300">
          <div className="flex flex-col items-center gap-4 duration-700 animate-in zoom-in-90 slide-in-from-bottom-4">
            <div className="grid size-16 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <Check className="size-8 animate-in zoom-in duration-500" />
            </div>
            <div className="text-center">
              <div className="text-lg font-semibold">
                {t("welcome")}
                {tenantName ? `, ${tenantName}` : ""}
              </div>
              <div className="mt-1 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                {t("loadingApp")}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
