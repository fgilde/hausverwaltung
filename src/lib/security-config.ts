import { MIN_PASSWORD_LENGTH } from "@/lib/password";

/** Einstellungen → Sicherheit: Standard und Grenzen; 0 bei loginLockAfter und sessionMaxDays = aus. */
export const SECURITY_FIELDS = {
  loginFreeAttempts: { def: 3, min: 1, max: 10 },
  loginWaitSeconds: { def: 10, min: 1, max: 600 },
  loginWaitMaxMinutes: { def: 10, min: 1, max: 1440 },
  loginLockAfter: { def: 0, min: 0, max: 50 },
  sessionMaxDays: { def: 0, min: 0, max: 365 },
  passwordMinLength: { def: MIN_PASSWORD_LENGTH, min: MIN_PASSWORD_LENGTH, max: 64 },
  alertDocuments: { def: 200, min: 10, max: 10_000 },
  alertExports: { def: 15, min: 1, max: 1000 },
} as const;

export type SecurityField = keyof typeof SECURITY_FIELDS;
export type SecurityConfig = Record<SecurityField, number>;
export const SECURITY_KEYS = Object.keys(SECURITY_FIELDS) as SecurityField[];

/** Formularwerte prüfen: ganze Zahlen in den Grenzen, sonst das erste falsche Feld. */
export function parseSecurityConfig(get: (key: SecurityField) => unknown): { data: SecurityConfig; invalid?: undefined } | { invalid: SecurityField } {
  const data = {} as SecurityConfig;
  for (const key of SECURITY_KEYS) {
    const raw = String(get(key) ?? "").trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < SECURITY_FIELDS[key].min || n > SECURITY_FIELDS[key].max) return { invalid: key };
    data[key] = n;
  }
  return { data };
}

export type LoginPolicy = Pick<SecurityConfig, "loginFreeAttempts" | "loginWaitSeconds" | "loginWaitMaxMinutes" | "loginLockAfter">;
export const LOGIN_POLICY_SELECT = { loginFreeAttempts: true, loginWaitSeconds: true, loginWaitMaxMinutes: true, loginLockAfter: true } as const;
export const DEFAULT_LOGIN_POLICY: LoginPolicy = {
  loginFreeAttempts: SECURITY_FIELDS.loginFreeAttempts.def, loginWaitSeconds: SECURITY_FIELDS.loginWaitSeconds.def,
  loginWaitMaxMinutes: SECURITY_FIELDS.loginWaitMaxMinutes.def, loginLockAfter: SECURITY_FIELDS.loginLockAfter.def,
};

/** Wartezeit nach dem n-ten Fehlversuch: erst keine, dann verdoppelt sie sich bis zur Obergrenze. */
export function waitAfter(failures: number, p: LoginPolicy): number {
  if (failures < p.loginFreeAttempts) return 0;
  return Math.min(p.loginWaitSeconds * 2 ** (failures - p.loginFreeAttempts), p.loginWaitMaxMinutes * 60) * 1000;
}

/** Gesperrt ist ein Konto nur, solange die Sperre eingeschaltet ist. */
export const isLocked = (user: { lockedAt: Date | null }, p: Pick<LoginPolicy, "loginLockAfter">) => p.loginLockAfter > 0 && !!user.lockedAt;
