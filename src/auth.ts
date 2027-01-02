import NextAuth, { type Session } from "next-auth";
import type { Provider } from "next-auth/providers";
import { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { oidcConfigFromEnv, passwordLoginEnabled, resolveSsoUser } from "@/lib/sso";
import { headers } from "next/headers";
import { isLocalRequest } from "@/lib/local-network";
import { passwordVersion, sessionCheck, totpSetupMissing } from "@/lib/session-check";
import { clientIp, loginWait, recordLoginAttempt, recordLoginSuccess, recordUnknown, totpWait, WARN_AT } from "@/lib/login-limit";
import { isLocked, LOGIN_POLICY_SELECT } from "@/lib/security-config";
import { countFailure, unknownPolicy, UNLOCKED } from "@/server/login-lock";
import { checkSecondFactor } from "@/server/totp";
import { noticeDevice, noticeFailures } from "@/server/security-alerts";

/** Nach Fehlversuchen: restliche Wartezeit in Sekunden steht im Code */
class WaitFirst extends CredentialsSignin {
  constructor(ms: number) {
    super();
    this.code = `wait_${Math.ceil(ms / 1000)}`;
  }
}
class AccountLocked extends CredentialsSignin {
  code = "locked";
}

/** Passwort stimmt, Code der Authenticator-App fehlt noch bzw. ist falsch (#270) */
class SecondFactorRequired extends CredentialsSignin {
  code = "totp_required";
}
class SecondFactorWrong extends CredentialsSignin {
  code = "totp_wrong";
}

// Vergleichs-Hash für unbekannte E-Mail-Adressen: bcrypt läuft immer, damit die Antwortzeit
// nicht verrät, ob es das Konto gibt.
const DUMMY_HASH = bcrypt.hashSync("havewa-no-such-user", 10);

const providers: Provider[] = [];

// E-Mail/Passwort, außer per AUTH_PASSWORD_LOGIN=false abgeschaltet (nur mit SSO, #101)
if (passwordLoginEnabled()) providers.push(
  Credentials({
    credentials: { email: {}, password: {}, code: {} },
    authorize: async (creds, request) => {
      const email = String(creds?.email ?? "");
      const password = String(creds?.password ?? "");
      if (!email || !password) return null;
      const ip = clientIp(request?.headers);
      const user = await prisma.user.findUnique({ where: { email }, include: { tenant: { select: { totpSkipLocal: true, ...LOGIN_POLICY_SELECT } } } });
      const policy = user?.tenant ?? (await unknownPolicy());
      const wait = loginWait(email, ip, policy);
      if (wait) throw new WaitFirst(wait);
      const tries = recordLoginAttempt(email, ip);
      const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
      const local = isLocalRequest(request?.headers);
      if (!user) {
        if (policy.loginLockAfter && recordUnknown(email) >= policy.loginLockAfter) throw new AccountLocked();
        return null;
      }
      // Die Verwaltung kann sich aus dem lokalen Netz selbst wieder freischalten; sonst hebt sie die Sperre in der
      // Benutzerliste auf. Ob das Passwort stimmt, verrät ein gesperrtes Konto nicht.
      if (isLocked(user, policy) && !(local && ["ADMIN", "VERWALTER"].includes(user.role))) throw new AccountLocked();
      if (!ok) {
        const locked = await countFailure(user, policy, ip);
        if (locked) throw new AccountLocked();
        if (tries === WARN_AT) void noticeFailures(user, "password", ip);
        return null;
      }
      recordLoginSuccess(email, ip);
      // Im lokalen Netz reicht je nach Einstellung das Passwort; die Sitzung merkt sich das und gilt dann nur dort
      const totpSkipped = !!user.totpEnabledAt && user.tenant.totpSkipLocal && local;
      if (user.totpEnabledAt && !totpSkipped) {
        const waitCode = totpWait(user.id, policy);
        if (waitCode) throw new WaitFirst(waitCode);
        const code = String(creds?.code ?? "").trim();
        if (!code) throw new SecondFactorRequired();
        const check = await checkSecondFactor(user, code, policy);
        if (check !== "ok") {
          if (await countFailure(user, policy, ip)) throw new AccountLocked();
          if (check === "warn") void noticeFailures(user, "code", ip);
          throw new SecondFactorWrong();
        }
      }
      if (user.failedLogins || user.lockedAt) await prisma.user.update({ where: { id: user.id }, data: UNLOCKED });
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        tenantId: user.tenantId,
        locale: user.locale,
        superAdmin: user.superAdmin,
        totpSkipped,
      };
    },
  }),
);

// Optionales OIDC/SSO — nur wenn per Env konfiguriert.
const oidc = oidcConfigFromEnv();
if (oidc) providers.push(oidc as unknown as Provider);

const next = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers,
  events: {
    async signIn({ user }) {
      const local = user.email ? await prisma.user.findUnique({ where: { email: user.email }, select: { id: true, tenantId: true, name: true } }) : null;
      if (local) await noticeDevice(local);
    },
  },
  callbacks: {
    // SSO meldet nur bestehende Benutzer an (kein Auto-Provisioning).
    async signIn({ user, account }) {
      if (account?.provider === "oidc") {
        return !!(await resolveSsoUser(user?.email));
      }
      return true;
    },
    async jwt({ token, user, account, profile, trigger, session }) {
      // Credentials: user trägt bereits Rolle/Mandant.
      if (user && account?.provider !== "oidc") {
        token.role = user.role;
        token.tenantId = user.tenantId;
        token.locale = user.locale;
        token.superAdmin = user.superAdmin ?? false;
        token.totpSkipped = user.totpSkipped ?? false;
        token.loginAt = Date.now();
      }
      // OIDC-Erstanmeldung: lokalen Benutzer per E-Mail auflösen und dessen
      // Identität (id/Rolle/Mandant) in den Token übernehmen.
      if (account?.provider === "oidc" && user?.email) {
        const local = await resolveSsoUser(user.email);
        if (local) {
          token.sub = local.id;
          token.role = local.role;
          token.tenantId = local.tenantId;
          token.locale = local.locale;
          token.superAdmin = local.superAdmin;
          // Single Logout (#149): id_token für die Abmeldung beim IdP, Kennungen für den Back-Channel-Logout
          token.sso = true;
          token.idToken = account.id_token;
          token.loginAt = Date.now();
          await prisma.user.update({
            where: { id: local.id },
            data: { ssoSub: typeof profile?.sub === "string" ? profile.sub : null, ssoSid: typeof profile?.sid === "string" ? profile.sid : null },
          });
        }
      }
      // Bei jeder Anfrage gegen die DB prüfen: gelöschte Benutzer, geändertes Passwort und
      // widerrufene Sitzungen (Single Logout) beenden die Sitzung; Rolle, Mandant und
      // Instanz-Admin kommen immer aus der DB statt aus dem beim Login ausgestellten Token.
      const db = token.sub
        ? await prisma.user.findUnique({
            where: { id: token.sub },
            select: { role: true, tenantId: true, locale: true, superAdmin: true, passwordHash: true, sessionsRevokedAt: true, totpEnabledAt: true, tenant: { select: { totpRoles: true, totpSkipLocal: true, sessionMaxDays: true } } },
          })
        : null;
      // Bei Anmeldung und nach eigener Passwortänderung (updateSession) den Passwortstand übernehmen. Ein Update kann
      // jeder Client auslösen, deshalb nur mit dem neuen Stand, den allein der Server kennt.
      if (db && (user || (trigger === "update" && session?.pwv === passwordVersion(db.passwordHash)))) token.pwv = passwordVersion(db.passwordHash);
      const check = sessionCheck(db, { loginAt: token.loginAt, pwv: token.pwv });
      if (!check) return null;
      Object.assign(token, check);
      token.totpSetup = totpSetupMissing(db, token.sso === true);
      token.totpSkipLocal = db?.tenant.totpSkipLocal ?? false;
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub!;
        session.user.role = token.role as UserRole;
        session.user.tenantId = token.tenantId as string;
        session.user.locale = token.locale as string;
        session.user.superAdmin = (token.superAdmin as boolean) ?? false;
        session.user.totpSetup = (token.totpSetup as boolean) ?? false;
        session.user.totpSkipped = (token.totpSkipped as boolean) ?? false;
        session.user.totpSkipLocal = (token.totpSkipLocal as boolean) ?? false;
      }
      return session;
    },
  },
});

export const { handlers, signIn, signOut, unstable_update: updateSession } = next;

/** Browser-Sitzung, auch wenn die vorgeschriebene Zwei-Faktor-Anmeldung noch eingerichtet werden muss. Nur für diesen Schritt. */
export async function signedInSession(): Promise<Session | null> {
  const session = await next.auth();
  if (!session?.user || !(session.user.totpSetup || session.user.totpSkipped)) return session;
  if (session.user.totpSkipLocal && isLocalRequest(await headers())) return { ...session, user: { ...session.user, totpSetup: false } };
  // im lokalen Netz ohne Code angemeldet, jetzt von außen (oder Einstellung aus): neu anmelden
  return session.user.totpSkipped ? null : session;
}

/**
 * Sitzung der Anfrage. Fehlt der vorgeschriebene zweite Faktor noch, gilt niemand als angemeldet: das sperrt
 * Seiten, Aktionen und Dateien an einer Stelle.
 */
export async function auth(): Promise<Session | null> {
  const session = await signedInSession();
  return session?.user?.totpSetup ? null : session;
}
