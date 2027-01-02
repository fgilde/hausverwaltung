import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { PropertyTaxDialog } from "@/components/niche-dialogs";
import { Button } from "@/components/ui/button";
import { bookGrundsteuerAsCost } from "@/server/actions/niche";
import { TaxTabs } from "@/components/tax-tabs";

export default async function GrundsteuerPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);

  const properties = await prisma.property.findMany({
    where: { tenantId: user.tenantId },
    include: { propertyTax: true },
    orderBy: { name: "asc" },
  });

  const jahr = (mess?: number | null, hebe?: number | null) =>
    mess && hebe ? Math.round(((mess * hebe) / 100) * 100) / 100 : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("grundsteuer.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("grundsteuer.subtitle")}</p>
      </div>

      <TaxTabs active="grundsteuer" />

      <Card>
        <CardContent className="p-0">
          {properties.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("dashboard.empty")}</p>
          ) : (
            <DataTable name="propertyTax" search={false} defaultSort="name:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead fixed col="name">{t("units.property")}</SortHead>
                  <SortHead col="az">{t("grundsteuer.aktenzeichen")}</SortHead>
                  <SortHead col="mess" firstDir="desc" className="text-right">{t("grundsteuer.messbetrag")}</SortHead>
                  <SortHead col="hebe" firstDir="desc" className="text-right">{t("grundsteuer.hebesatz")}</SortHead>
                  <SortHead col="year" firstDir="desc" className="text-right">{t("grundsteuer.yearly")}</SortHead>
                  <SortHead csv={false} className="w-16 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={6}>
                {properties.map((p) => {
                  const tax = p.propertyTax;
                  const mess = tax?.messbetrag ? Number(tax.messbetrag) : null;
                  const hebe = tax?.hebesatz ? Number(tax.hebesatz) : null;
                  return (
                    <DataRow key={p.id} sort={{ name: p.name, az: tax?.aktenzeichen ?? null, mess, hebe, year: jahr(mess, hebe) }} search={`${p.name} ${tax?.aktenzeichen ?? ""}`}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell col="az" className="text-muted-foreground">{tax?.aktenzeichen ?? t("common.none")}</TableCell>
                      <TableCell col="mess" className="text-right">{mess ? money(mess, locale, currency) : t("common.none")}</TableCell>
                      <TableCell col="hebe" className="text-right">{hebe ? `${hebe} %` : t("common.none")}</TableCell>
                      <TableCell col="year" className="text-right font-medium">{money(jahr(mess, hebe), locale, currency)}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {mess && hebe ? (
                            <form action={bookGrundsteuerAsCost}>
                              <input type="hidden" name="propertyId" value={p.id} />
                              <Button type="submit" variant="ghost" size="sm" title={t("niche.bookAsCostHint")}>
                                {t("niche.bookAsCost")}
                              </Button>
                            </form>
                          ) : null}
                          <PropertyTaxDialog
                            propertyId={p.id}
                            tax={
                              tax
                                ? {
                                    aktenzeichen: tax.aktenzeichen,
                                    grundsteuerwert: tax.grundsteuerwert ? String(tax.grundsteuerwert) : null,
                                    messbetrag: tax.messbetrag ? String(tax.messbetrag) : null,
                                    hebesatz: tax.hebesatz ? String(tax.hebesatz) : null,
                                    note: tax.note,
                                  }
                                : undefined
                            }
                          />
                        </div>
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
