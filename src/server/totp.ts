import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import { hashRecoveryCode, verifyTotp } from "@/lib/totp";
import { clearTotpAttempts, recordTotpAttempt, totpWait, WARN_AT } from "@/lib/login-limit";
import type { LoginPolicy } from "@/lib/security-config";

export type SecondFactor = "ok" | "wrong" | "warn" | "blocked";
type Row = Pick<User, "id" | "totpSecretEnc" | "totpLastStep" | "totpRecovery">;

/** Code der App oder Notfallcode prüfen und verbrauchen. „warn“: falsch, zum zehnten Mal in Folge. Die Begrenzung gilt je Konto über alle Adressen. */
export async function checkSecondFactor(user: Row, code: string, policy: LoginPolicy): Promise<SecondFactor> {
  if (totpWait(user.id, policy)) return "blocked";
  const tries = recordTotpAttempt(user.id);
  if (!(await consume(user, code.trim()))) return tries === WARN_AT ? "warn" : "wrong";
  clearTotpAttempts(user.id);
  return "ok";
}

async function consume(user: Row, code: string): Promise<boolean> {
  if (/^[\d\s]+$/.test(code)) {
    let secret: string;
    try {
      secret = decryptSecret(user.totpSecretEnc ?? "");
    } catch {
      return false; // AUTH_SECRET geändert: Notfallcodes gelten weiter
    }
    const step = verifyTotp(secret, code, user.totpLastStep);
    if (step === null) return false;
    // im selben Schritt verbrauchen, damit zwei gleichzeitige Anfragen den Code nicht doppelt nutzen
    const used = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    return used.count === 1;
  }
  const hash = hashRecoveryCode(user.id, code);
  if (!user.totpRecovery.includes(hash)) return false;
  const used = await prisma.user.updateMany({
    where: { id: user.id, totpRecovery: { equals: user.totpRecovery } },
    data: { totpRecovery: user.totpRecovery.filter((h) => h !== hash) },
  });
  return used.count === 1;
}
