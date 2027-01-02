import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { requireSignedIn } from "@/lib/rbac";
import { PasswordShell } from "@/components/password-shell";
import { TwoFactor } from "@/components/two-factor";

/** Eigene Zwei-Faktor-Anmeldung; auch ohne fertige Einrichtung erreichbar, wenn sie Pflicht ist (#270). */
export default async function TwoFactorPage() {
  const user = await requireSignedIn();
  const t = await getTranslations("twoFactor");
  const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { totpEnabledAt: true, totpRecovery: true } });
  return (
    <PasswordShell title={t("title")}>
      <TwoFactor enabled={!!row.totpEnabledAt} codesLeft={row.totpRecovery.length} required={user.totpSetup} />
    </PasswordShell>
  );
}
