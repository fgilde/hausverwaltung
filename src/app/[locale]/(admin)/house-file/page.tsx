import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Button } from "@/components/ui/button";
import { PropertyFile } from "@/components/unit-file";

/** Hausakte aus dem Menü: gewähltes oder einziges Objekt, bei mehreren mit Auswahl. */
export default async function HouseFilePage({ searchParams }: { searchParams: Promise<{ propertyId?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const t = await getTranslations();
  const locale = await getLocale();
  const properties = await prisma.property.findMany({ where: { tenantId: user.tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const current = properties.find((p) => p.id === sp.propertyId) ?? properties[0];
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.houseFile")}</h1>
        {properties.length > 1 ? (
          <div className="flex flex-wrap gap-2" data-testid="house-select">
            {properties.map((p) => (
              <Button key={p.id} size="sm" variant={p.id === current.id ? "default" : "outline"} render={<Link href={`/house-file?propertyId=${p.id}`} />}>{p.name}</Button>
            ))}
          </div>
        ) : current ? (
          <Link href={`/properties/${current.id}`} className="text-sm text-muted-foreground hover:underline">{current.name}</Link>
        ) : (
          <p className="text-sm text-muted-foreground">{t("properties.empty")}</p>
        )}
      </div>
      {current && (
        <PropertyFile
          propertyId={current.id}
          tenantId={user.tenantId}
          canWrite={roleAllows(user.role, WRITE_ROLES)}
          fmt={{ locale, currency: await getTenantCurrency(user.tenantId), df: await getDateLocale(locale) }}
        />
      )}
    </div>
  );
}
