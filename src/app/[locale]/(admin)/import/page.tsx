import { getTranslations } from "next-intl/server";
import { requireWriter } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { isSourceSystem } from "@/lib/migrate-fields";
import { MigrationAssistant } from "@/components/migration-assistant";

// Datenübernahme aus anderen Systemen: nach der Ersteinrichtung (?welcome=1) und jederzeit später
export default async function ImportPage({ searchParams }: { searchParams: Promise<{ system?: string; welcome?: string }> }) {
  const sp = await searchParams;
  const user = await requireWriter();
  const t = await getTranslations("migrate");
  const properties = await prisma.property.findMany({ where: { tenantId: user.tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" } });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>
      {sp.welcome && <p className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">{t("welcome")}</p>}
      <MigrationAssistant properties={properties} initialSystem={sp.system && isSourceSystem(sp.system) ? sp.system : undefined} />
    </div>
  );
}
