import { prisma } from "@/lib/prisma";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

/** Mindestlänge des Mandanten; Meldung, wenn das neue Passwort zu kurz ist. */
export async function passwordError(tenantId: string, password: string): Promise<string | null> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { passwordMinLength: true } });
  const min = Math.max(MIN_PASSWORD_LENGTH, t?.passwordMinLength ?? 0);
  return password.length < min ? `Passwort zu kurz (min. ${min} Zeichen).` : null;
}
