import { createHash } from "node:crypto";
import type { UserRole } from "@prisma/client";

// Abgleich der JWT-Sitzung mit dem aktuellen Stand des Benutzers in der DB (bei jeder Anfrage,
// aus dem jwt-Callback in src/auth.ts). Ohne diesen Abgleich galten Rolle, Mandant und
// Instanz-Admin aus dem Token bis zu dessen Ablauf, auch für gelöschte Benutzer.

/** Kurzer Fingerabdruck des Passwort-Hashs: ändert sich mit jedem neuen Passwort. */
export function passwordVersion(passwordHash: string): string {
  return createHash("sha256").update(passwordHash).digest("base64url").slice(0, 16);
}

export type SessionUserRow = {
  role: UserRole;
  tenantId: string;
  locale: string;
  superAdmin: boolean;
  passwordHash: string;
  sessionsRevokedAt: Date | null;
  totpEnabledAt?: Date | null;
  tenant?: { totpRoles: UserRole[]; sessionMaxDays?: number };
};

/** Zweiter Faktor ist für die Rolle Pflicht, aber noch nicht eingerichtet. Bei SSO prüft der Identity Provider. */
export function totpSetupMissing(user: SessionUserRow | null, sso: boolean): boolean {
  return !!user && !sso && !user.totpEnabledAt && !!user.tenant?.totpRoles.includes(user.role);
}

/**
 * null = Sitzung beenden: Benutzer gelöscht, Sitzungen nach der Anmeldung widerrufen oder das
 * Anmeldung älter als erlaubt oder das Passwort seit der Anmeldung geändert (auch Tokens ohne Passwortstand, also von vor dieser
 * Prüfung). Sonst die aktuellen Werte für den Token.
 */
export function sessionCheck(
  user: SessionUserRow | null,
  token: { loginAt?: unknown; pwv?: unknown },
  now = Date.now(),
): { role: UserRole; tenantId: string; locale: string; superAdmin: boolean } | null {
  if (!user) return null;
  const loginAt = typeof token.loginAt === "number" ? token.loginAt : 0;
  if (user.sessionsRevokedAt && user.sessionsRevokedAt.getTime() > loginAt) return null;
  const days = user.tenant?.sessionMaxDays;
  if (days && loginAt + days * 86_400_000 <= now) return null;
  if (token.pwv !== passwordVersion(user.passwordHash)) return null;
  return { role: user.role, tenantId: user.tenantId, locale: user.locale, superAdmin: user.superAdmin };
}
