import { getTranslations } from "next-intl/server";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { ContractsList } from "@/components/contracts";

/** Alle Verträge des Mandanten: Dienstleister, Versorger, Versicherungen, Wartung. */
export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const user = await requireUser();
  const { kind } = await searchParams;
  const t = await getTranslations();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t("contracts.title")}</h1>
      <ContractsList tenantId={user.tenantId} kind={kind} canWrite={roleAllows(user.role, WRITE_ROLES)} />
    </div>
  );
}
