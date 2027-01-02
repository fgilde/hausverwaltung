"use server";

import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { assignableRoles, requireRole, requireSignedIn } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUrl, verifyTotp } from "@/lib/totp";
import { clearTotpAttempts, recordTotpAttempt, totpWait } from "@/lib/login-limit";
import { LOGIN_POLICY_SELECT } from "@/lib/security-config";
import { checkSecondFactor } from "@/server/totp";
import type { ActionState } from "@/lib/schemas";

// Zwei-Faktor-Anmeldung (#270). Alle Aktionen verlangen das Passwort: eine fremde, offene Sitzung reicht nicht.

export type TwoFactorError = "password" | "code" | "blocked" | "expired";
export type TwoFactorState = { ok?: boolean; error?: TwoFactorError; codes?: string[] };
export type TwoFactorSetup = { qr: string; secret: string; setup: string };

const SETUP_MS = 15 * 60_000;

/** Neuer Schlüssel für die App. Gespeichert wird er erst mit dem bestätigten Code; bis dahin liegt er verschlüsselt beim Browser. */
export async function startTwoFactor(): Promise<TwoFactorSetup> {
  const user = await requireSignedIn();
  const tenant = await prisma.tenant.findUnique({ where: { id: user.homeTenantId }, select: { name: true } });
  const secret = generateTotpSecret();
  return {
    qr: await QRCode.toDataURL(otpauthUrl(secret, user.email ?? "", tenant?.name ? `HaVeWa ${tenant.name}` : "HaVeWa"), { margin: 2, width: 240 }),
    secret,
    setup: encryptSecret(JSON.stringify({ userId: user.id, secret, until: Date.now() + SETUP_MS })),
  };
}

async function account(fd: FormData) {
  const session = await requireSignedIn();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.id }, include: { tenant: { select: LOGIN_POLICY_SELECT } } });
  if (totpWait(user.id, user.tenant)) return { session, user, error: "blocked" as const };
  if (!(await bcrypt.compare(String(fd.get("password") ?? ""), user.passwordHash))) {
    recordTotpAttempt(user.id);
    return { session, user, error: "password" as const };
  }
  return { session, user, error: undefined };
}

function newCodes(userId: string) {
  const codes = generateRecoveryCodes();
  return { codes, hashes: codes.map((c) => hashRecoveryCode(userId, c)) };
}

export async function enableTwoFactor(_p: TwoFactorState, fd: FormData): Promise<TwoFactorState> {
  const { session, user, error } = await account(fd);
  if (error) return { error };
  let setup: { userId: string; secret: string; until: number };
  try {
    setup = JSON.parse(decryptSecret(String(fd.get("setup") ?? "")));
  } catch {
    return { error: "expired" };
  }
  if (setup.userId !== user.id || setup.until < Date.now()) return { error: "expired" };
  const step = verifyTotp(setup.secret, String(fd.get("code") ?? ""));
  if (step === null) {
    recordTotpAttempt(user.id);
    return { error: "code" };
  }
  const { codes, hashes } = newCodes(user.id);
  // nur wenn noch nicht aktiv: ein Wechsel geht über das Ausschalten mit dem alten Code
  const done = await prisma.user.updateMany({
    where: { id: user.id, totpEnabledAt: null },
    data: { totpSecretEnc: encryptSecret(setup.secret), totpEnabledAt: new Date(), totpLastStep: step, totpRecovery: hashes },
  });
  if (!done.count) return { error: "expired" };
  clearTotpAttempts(user.id);
  await audit(session, "UPDATE", "User", user.id, "Zwei-Faktor-Anmeldung eingeschaltet");
  return { ok: true, codes };
}

export async function disableTwoFactor(_p: TwoFactorState, fd: FormData): Promise<TwoFactorState> {
  const { session, user, error } = await account(fd);
  if (error) return { error };
  const check = await checkSecondFactor(user, String(fd.get("code") ?? ""), user.tenant);
  if (check !== "ok") return { error: check === "blocked" ? "blocked" : "code" };
  await prisma.user.update({ where: { id: user.id }, data: CLEARED });
  await audit(session, "UPDATE", "User", user.id, "Zwei-Faktor-Anmeldung ausgeschaltet");
  return { ok: true };
}

export async function renewRecoveryCodes(_p: TwoFactorState, fd: FormData): Promise<TwoFactorState> {
  const { session, user, error } = await account(fd);
  if (error) return { error };
  const check = await checkSecondFactor(user, String(fd.get("code") ?? ""), user.tenant);
  if (check !== "ok") return { error: check === "blocked" ? "blocked" : "code" };
  const { codes, hashes } = newCodes(user.id);
  await prisma.user.update({ where: { id: user.id }, data: { totpRecovery: hashes } });
  await audit(session, "UPDATE", "User", user.id, "Notfallcodes neu erzeugt");
  return { ok: true, codes };
}

const CLEARED = { totpSecretEnc: null, totpEnabledAt: null, totpLastStep: null, totpRecovery: [] };

/** Gerät verloren: Verwaltung setzt die Zwei-Faktor-Anmeldung eines anderen Benutzers zurück (Rechte wie beim Passwort). */
export async function resetTwoFactor(_p: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await requireRole(["VERWALTER"]);
  const target = await prisma.user.findFirst({
    where: { id: String(fd.get("id") ?? ""), tenantId: actor.tenantId },
    select: { id: true, role: true, name: true },
  });
  if (!target) return { error: "Benutzer nicht gefunden." };
  // das eigene Konto nur mit Code unter „Zwei-Faktor-Anmeldung“
  if (target.id === actor.id || !assignableRoles(actor.role).includes(target.role)) return { error: "Keine Berechtigung." };
  await prisma.user.update({ where: { id: target.id }, data: CLEARED });
  clearTotpAttempts(target.id);
  await audit(actor, "UPDATE", "User", target.id, `Zwei-Faktor-Anmeldung zurückgesetzt: ${target.name}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Rollen, die sich nur mit zweitem Faktor anmelden dürfen, und ob er im lokalen Netz entfällt. */
export async function updateTwoFactorRoles(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const given = fd.getAll("roles").map(String);
  const totpRoles = assignableRoles("ADMIN").filter((r) => given.includes(r));
  const totpSkipLocal = fd.get("skipLocal") === "on";
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { totpRoles, totpSkipLocal } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Zwei-Faktor-Anmeldung Pflicht: ${totpRoles.join(", ") || "keine Rolle"}${totpSkipLocal ? "; im lokalen Netz nicht verlangt" : ""}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
