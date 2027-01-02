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
import { clientIp, loginBlocked, recordLoginAttempt, recordLoginSuccess } from "@/lib/login-limit";
import { checkSecondFactor } from "@/server/totp";

class TooManyAttempts extends CredentialsSignin {
  code = "rate_limited";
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
      if (loginBlocked(email, ip)) throw new TooManyAttempts();
      recordLoginAttempt(email, ip);
      const user = await prisma.user.findUnique({ where: { email }, include: { tenant: { select: { totpSkipLocal: true } } } });
      const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok) return null;
      // Im lokalen Netz reicht je nach Einstellung das Passwort; die Sitzung merkt sich das und gilt dann nur dort
      const totpSkipped = !!user.totpEnabledAt && user.tenant.totpSkipLocal && isLocalRequest(request?.headers);
      if (user.totpEnabledAt && !totpSkipped) {
        const code = String(creds?.code ?? "").trim();
        if (!code) throw new SecondFactorRequired();
        const check = await checkSecondFactor(user, code);
        if (check !== "ok") throw check === "blocked" ? new TooManyAttempts() : new SecondFactorWrong();
      }
      recordLoginSuccess(email, ip);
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
            select: { role: true, tenantId: true, locale: true, superAdmin: true, passwordHash: true, sessionsRevokedAt: true, totpEnabledAt: true, tenant: { select: { totpRoles: true, totpSkipLocal: true } } },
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
