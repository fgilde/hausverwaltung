import { prisma } from "@/lib/prisma";
import { isSealed, sealSecret } from "@/lib/crypto";

const FIELDS = ["smtpPassword", "imapPassword", "aiApiKey"] as const;

/** Beim Start: früher im Klartext gespeicherte Zugangsdaten der Mandanten verschlüsseln. */
export async function sealStoredSecrets() {
  const tenants = await prisma.tenant.findMany({ select: { id: true, smtpPassword: true, imapPassword: true, aiApiKey: true } });
  for (const t of tenants) {
    for (const f of FIELDS) {
      const old = t[f];
      if (!old || isSealed(old)) continue;
      // nur den gelesenen Stand ersetzen, falls gerade jemand ein neues Passwort speichert
      await prisma.tenant.updateMany({ where: { id: t.id, [f]: old }, data: { [f]: sealSecret(old) } });
    }
  }
}
