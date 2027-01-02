"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { assignableRoles, requireRole } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { clearTotpAttempts } from "@/lib/login-limit";
import { parseSecurityConfig, SECURITY_KEYS, type SecurityField } from "@/lib/security-config";
import { UNLOCKED } from "@/server/login-lock";
import type { ActionState } from "@/lib/schemas";

export type SecurityState = { ok?: boolean; invalid?: SecurityField };

/** Einstellungen → Sicherheit speichern. */
export async function updateSecurityConfig(_p: SecurityState, fd: FormData): Promise<SecurityState> {
  const user = await requireRole(["ADMIN"]);
  const r = parseSecurityConfig((k) => fd.get(k));
  if (r.invalid) return { invalid: r.invalid };
  const before = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
  const changed = SECURITY_KEYS.filter((k) => before[k] !== r.data[k]);
  if (changed.length) {
    await prisma.tenant.update({ where: { id: user.tenantId }, data: r.data });
    // Sperre ausgeschaltet: alte Sperren nicht beim nächsten Einschalten wieder aufleben lassen
    if (!r.data.loginLockAfter) await prisma.user.updateMany({ where: { tenantId: user.tenantId }, data: UNLOCKED });
    await audit(user, "UPDATE", "Tenant", user.tenantId, `Sicherheit: ${changed.map((k) => `${k} ${before[k]} → ${r.data[k]}`).join(", ")}`);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Gesperrtes Konto wieder freigeben (Rechte wie beim Passwort). */
export async function unlockUser(_p: ActionState, fd: FormData): Promise<ActionState> {
  const actor = await requireRole(["VERWALTER"]);
  const target = await prisma.user.findFirst({ where: { id: String(fd.get("id") ?? ""), tenantId: actor.tenantId }, select: { id: true, role: true, name: true } });
  if (!target) return { error: "Benutzer nicht gefunden." };
  if (!assignableRoles(actor.role).includes(target.role)) return { error: "Keine Berechtigung." };
  await prisma.user.update({ where: { id: target.id }, data: UNLOCKED });
  clearTotpAttempts(target.id);
  await audit(actor, "UPDATE", "User", target.id, `Konto entsperrt: ${target.name}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
