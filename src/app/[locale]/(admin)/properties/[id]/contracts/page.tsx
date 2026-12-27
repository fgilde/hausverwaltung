import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { Button } from "@/components/ui/button";
import { PropertyNav } from "@/components/property-nav";
import { ContractsList } from "@/components/contracts";

/** Verträge eines Objekts (gemeinsame Liste inkl. Versicherungen und Wartung). */
export default async function PropertyContractsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string }> }) {
  const { id } = await params;
  const { kind } = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const property = await prisma.property.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true, name: true } });
  if (!property) notFound();
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Button variant="ghost" size="sm" render={<Link href="/properties" />}>
          <ArrowLeft className="size-4" />
          {t("properties.title")}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">{property.name}</h1>
      </div>
      <PropertyNav propertyId={id} active="contracts" />
      <ContractsList tenantId={user.tenantId} propertyId={id} kind={kind} canWrite={roleAllows(user.role, WRITE_ROLES)} />
    </div>
  );
}
