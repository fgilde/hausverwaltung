import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, decimal } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvMoney, csvNumber, unitSortKey } from "@/lib/data-table";

export default async function ZensusPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const now = new Date();

  const units = await prisma.unit.findMany({
    where: { tenantId: user.tenantId },
    include: {
      building: { include: { property: true } },
      leases: { select: { startDate: true, endDate: true, rentCold: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  const activeLease = (u: (typeof units)[number]) =>
    u.leases.find((l) => l.startDate <= now && (!l.endDate || l.endDate >= now));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("zensus.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("zensus.subtitle")}</p>
      </div>

      <Card>
        <CardContent className="p-0">
          {units.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("units.empty")}</p>
          ) : (
            <DataTable csvName={t("zensus.title")} csvColumns={[t("units.property"), t("units.building"), t("fields.label"), t("fields.type"), t("fields.area"), t("fields.rooms"), t("zensus.rent"), t("units.status")]} defaultSort="unit:asc" filters={[{ col: "status", label: t("units.status"), options: [{ value: "occupied", label: t("units.occupied") }, { value: "vacant", label: t("units.vacant") }] }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="property">{t("units.property")}</SortHead>
                  <SortHead col="unit">{t("fields.label")}</SortHead>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="area" firstDir="desc" className="text-right">{t("fields.area")}</SortHead>
                  <SortHead col="rooms" firstDir="desc" className="text-right">{t("fields.rooms")}</SortHead>
                  <SortHead col="rent" firstDir="desc" className="text-right">{t("zensus.rent")}</SortHead>
                  <SortHead col="status">{t("units.status")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7}>
                {units.map((u) => {
                  const l = activeLease(u);
                  return (
                    <DataRow key={u.id} sort={{ property: unitSortKey(u.building.property.name, u.label), unit: unitSortKey(u.building.property.name, u.label), type: t(`unitType.${u.type}`), area: Number(u.area), rooms: u.rooms ? Number(u.rooms) : null, rent: l ? Number(l.rentCold) : null, status: l ? 0 : 1 }} search={`${u.building.property.name} ${u.label} ${t(`unitType.${u.type}`)}`} filter={{ status: l ? "occupied" : "vacant" }}
                      csv={[
                        u.building.property.name, u.building.name, u.label, t(`unitType.${u.type}`), csvNumber(Number(u.area), locale), u.rooms ? csvNumber(Number(u.rooms), locale) : "",
                        l ? csvMoney(Number(l.rentCold), locale) : "", t(l ? "units.occupied" : "units.vacant"),
                      ]}>
                      <TableCell className="text-muted-foreground">{u.building.property.name}</TableCell>
                      <TableCell className="font-medium">{u.label}</TableCell>
                      <TableCell>{t(`unitType.${u.type}`)}</TableCell>
                      <TableCell className="text-right">{decimal(Number(u.area), locale)}</TableCell>
                      <TableCell className="text-right">{u.rooms ? decimal(Number(u.rooms), locale) : t("common.none")}</TableCell>
                      <TableCell className="text-right">{l ? money(Number(l.rentCold), locale, currency) : t("common.none")}</TableCell>
                      <TableCell>
                        {l ? (
                          <Badge variant="secondary">{t("units.occupied")}</Badge>
                        ) : (
                          <Badge variant="outline">{t("units.vacant")}</Badge>
                        )}
                      </TableCell>
                    </DataRow>
                  );
                })}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
