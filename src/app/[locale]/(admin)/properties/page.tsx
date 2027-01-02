import { getLocale, getTranslations } from "next-intl/server";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { getDateLocale } from "@/lib/date-locale";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Download } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { PropertyDialog, propertyTaxData } from "@/components/entity-dialogs";
import { ImportDialog } from "@/components/import-dialog";
import { extraColumns, customColumns } from "@/components/extra-columns";
import { DeleteButton } from "@/components/delete-button";
import { deleteProperty } from "@/server/actions/objects";

export default async function PropertiesPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);

  const [properties, customDefs] = await Promise.all([
    prisma.property.findMany({
      where: { tenantId: user.tenantId },
      include: { buildings: { include: { units: { select: { area: true } } } }, landlord: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "PROPERTY" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
  ]);
  const importPresets = (
    await prisma.importPreset.findMany({ where: { tenantId: user.tenantId, entity: "property" }, orderBy: { createdAt: "asc" } })
  ).map((p) => ({ id: p.id, name: p.name, mapping: p.mapping as Record<string, number> }));

  const unitCount = (p: (typeof properties)[number]) =>
    p.buildings.reduce((a, b) => a + b.units.length, 0);

  // Zusatzspalten, über die Spaltenauswahl einblendbar
  type Row = (typeof properties)[number];
  const more = extraColumns<Row>([
    { col: "street", label: t("fields.street"), kind: "text", value: (p) => p.street },
    { col: "area", label: t("fields.area"), kind: "number", value: (p) => p.buildings.flatMap((b) => b.units).reduce((a, u) => a + Number(u.area), 0) },
    { col: "buildYear", label: t("tax.buildYear"), kind: "text", value: (p) => p.buildYear },
    { col: "landlord", label: t("properties.landlord"), kind: "text", value: (p) => (p.landlord ? `${p.landlord.firstName} ${p.landlord.lastName}`.trim() : null) },
    { col: "purchasePrice", label: t("extraColumns.purchasePrice"), kind: "money", value: (p) => (p.purchasePrice != null ? Number(p.purchasePrice) : null) },
    { col: "purchaseDate", label: t("extraColumns.purchaseDate"), kind: "date", value: (p) => p.purchaseDate },
    ...customColumns<Row>(customDefs),
  ], { locale, currency, df });

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("properties.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("properties.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" render={<a href="/api/export/properties" />}>
            <Download className="size-4" />
            {t("common.exportCsv")}
          </Button>
          <ImportDialog entity="property" presets={importPresets} />
          <PropertyDialog customDefs={customDefs} />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {properties.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("properties.empty")}</p>
          ) : (
            <DataTable name="properties" off={more.off} csvName={t("properties.title")} defaultSort="name:asc" filters={[{ col: "mgmt", label: t("fields.management"), options: [...new Set(properties.map((p) => p.management))].map((m) => ({ value: m, label: t(`managementType.${m}`) })) }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead fixed col="name">{t("fields.name")}</SortHead>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="mgmt">{t("fields.management")}</SortHead>
                  <SortHead col="loc">{t("dashboard.location")}</SortHead>
                  <SortHead col="buildings" firstDir="desc" className="text-right">{t("properties.buildings")}</SortHead>
                  <SortHead col="units" firstDir="desc" className="text-right">{t("properties.units")}</SortHead>
                  {more.heads}
                  <SortHead csv={false} className="w-24 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7 + more.off.length}>
                {properties.map((p) => (
                  <DataRow key={p.id} sort={{ name: p.name, type: t(`propertyType.${p.type}`), mgmt: p.management, loc: `${p.city ?? ""} ${p.zip ?? ""}`, buildings: p.buildings.length, units: unitCount(p), ...more.sort(p) }} search={`${p.name} ${p.street ?? ""} ${p.zip ?? ""} ${p.city ?? ""} ${t(`propertyType.${p.type}`)}`} filter={{ mgmt: p.management }}>
                    <TableCell className="font-medium">
                      <Link href={`/properties/${p.id}`} className="hover:underline">
                        {p.name}
                      </Link>
                    </TableCell>
                    <TableCell col="type">{t(`propertyType.${p.type}`)}</TableCell>
                    <TableCell col="mgmt">
                      <Badge variant={p.management === "WEG" ? "secondary" : "outline"}>
                        {t(`managementType.${p.management}`)}
                      </Badge>
                    </TableCell>
                    <TableCell col="loc" className="text-muted-foreground">
                      {p.zip} {p.city}
                    </TableCell>
                    <TableCell col="buildings" className="text-right">{p.buildings.length}</TableCell>
                    <TableCell col="units" className="text-right">{unitCount(p)}</TableCell>
                    {more.cells(p)}
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <PropertyDialog
                          customDefs={customDefs}
                          property={{
                            id: p.id,
                            name: p.name,
                            street: p.street,
                            zip: p.zip,
                            city: p.city,
                            type: p.type,
                            management: p.management,
                            meaTotal: p.meaTotal,
                            landlordId: p.landlordId,
                            rentCapPercent: p.rentCapPercent,
                            feeType: p.feeType,
                            feeValue: String(p.feeValue),
                            areaModel: p.areaModel,
                            totalArea: p.totalArea != null ? String(p.totalArea) : undefined,
                            billingStartMonth: p.billingStartMonth,
                            ...propertyTaxData(p),
                            custom: (p.custom as Record<string, string>) ?? {},
                          }}
                        />
                        <DeleteButton action={deleteProperty} id={p.id} />
                      </div>
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
