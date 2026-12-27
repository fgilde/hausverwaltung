"use server";

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import type { ActionState } from "@/lib/schemas";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getToken } from "next-auth/jwt";
import { signOut, updateSession } from "@/auth";
import { MIN_PASSWORD_LENGTH, passwordTooShort } from "@/lib/password";
import { passwordVersion } from "@/lib/session-check";
import { ssoLogoutUrl } from "@/lib/sso";
import { routing } from "@/i18n/routing";

/** Eigenes Passwort ändern (alle angemeldeten Rollen, inkl. Portal). */
export async function changePassword(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  if (passwordTooShort(next)) return { error: `Neues Passwort zu kurz (min. ${MIN_PASSWORD_LENGTH} Zeichen).` };

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!dbUser || !(await bcrypt.compare(current, dbUser.passwordHash))) {
    return { error: "Aktuelles Passwort ist falsch." };
  }
  const passwordHash = await bcrypt.hash(next, 10);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  await audit(user, "UPDATE", "User", user.id, "Passwort geändert");
  // Andere Sitzungen dieses Benutzers enden (Passwortstand im Token passt nicht mehr), die eigene
  // bekommt den neuen Stand.
  await updateSession({ pwv: passwordVersion(passwordHash) } as Parameters<typeof updateSession>[0]);
  return { ok: true };
}

/**
 * Abmelden (#149): lokale Sitzung beenden; bei SSO-Anmeldung danach zum Logout des IdP,
 * damit auch dort die Sitzung endet (RP-Initiated Logout). Ohne end_session_endpoint wie bisher.
 */
export async function logout(locale: string) {
  const h = await headers();
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  let token: Awaited<ReturnType<typeof getToken>> = null;
  // Cookie-Name hängt von HTTPS ab (__Secure-…): beide versuchen
  for (const secureCookie of [true, false]) token ??= await getToken({ req: { headers: h }, secret, secureCookie });
  const loc = (routing.locales as readonly string[]).includes(locale) ? locale : routing.defaultLocale;
  const base = (process.env.APP_URL ?? process.env.AUTH_URL)?.replace(/\/api\/auth\/?$/, "").replace(/\/$/, "")
    ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const idp = token?.sso ? await ssoLogoutUrl(typeof token.idToken === "string" ? token.idToken : undefined, `${base}/${loc}/login`) : null;
  await signOut({ redirect: false });
  redirect(idp ?? `/${loc}/login`);
}
