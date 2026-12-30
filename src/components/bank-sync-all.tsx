import { getLocale, getTranslations } from "next-intl/server";
import { SyncAllButton } from "@/components/bank-sync";
import { getDateLocale } from "@/lib/date-locale";
import { dateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { oldestSync } from "@/lib/bank-last-sync";

/** Abruf aller verbundenen Konten samt Zeitpunkt des letzten Abrufs; ohne verbundenes Konto nichts. */
export async function BankSyncAll({ tenantId }: { tenantId: string }) {
  const links = await prisma.bankLink.findMany({ where: { tenantId }, select: { lastSyncAt: true } });
  if (!links.length) return null;
  const [t, locale] = await Promise.all([getTranslations("bank"), getLocale()]);
  const last = oldestSync(links);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground" data-testid="bank-last-sync">
        {last ? `${t("lastSync")}: ${dateTime(last, await getDateLocale(locale))}` : t("neverSynced")}
      </span>
      <SyncAllButton variant="outline" />
    </div>
  );
}
