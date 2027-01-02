import { prisma } from "@/lib/prisma";
import { noticeLock } from "@/server/security-alerts";
import { DEFAULT_LOGIN_POLICY, LOGIN_POLICY_SELECT, type LoginPolicy } from "@/lib/security-config";

// Sperre eines Kontos nach zu vielen Fehlversuchen in Folge; sie bleibt, bis die Verwaltung sie aufhebt.

export const UNLOCKED = { failedLogins: 0, lockedAt: null };

/** Regeln für Adressen ohne Konto: wie beim ersten Mandanten, damit sie sich nicht von einem Konto unterscheiden. */
export async function unknownPolicy(): Promise<LoginPolicy> {
  return (await prisma.tenant.findFirst({ orderBy: { createdAt: "asc" }, select: LOGIN_POLICY_SELECT })) ?? DEFAULT_LOGIN_POLICY;
}

/** Fehlversuch am Konto zählen und bei Erreichen der Grenze sperren. true = eben gesperrt. */
export async function countFailure(user: { id: string; tenantId: string; name: string }, policy: LoginPolicy, ip: string | null): Promise<boolean> {
  if (!policy.loginLockAfter) return false;
  const { failedLogins } = await prisma.user.update({ where: { id: user.id }, data: { failedLogins: { increment: 1 } }, select: { failedLogins: true } });
  if (failedLogins < policy.loginLockAfter) return false;
  const done = await prisma.user.updateMany({ where: { id: user.id, lockedAt: null }, data: { lockedAt: new Date() } });
  if (done.count) void noticeLock(user, failedLogins, ip);
  return done.count === 1;
}
