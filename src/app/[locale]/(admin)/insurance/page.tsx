import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { InsuranceDialog } from "@/components/niche-dialogs";
import { extraColumns } from "@/components/extra-columns";
import { DeleteButton } from "@/components/delete-button";
import { LinkedDocs } from "@/components/document-dialog";
import { deleteInsurance, bookInsuranceAsCost } from "@/server/actions/niche";
import { Button } from "@/components/ui/button";

export default async function InsurancePage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;
  const now = new Date();

  const [insurances, properties] = await Promise.all([
    prisma.insurance.findMany({
      where: { tenantId },
      include: { property: { select: { name: true } }, _count: { select: { documents: true } } },
      orderBy: [{ property: { name: "asc" } }, { type: "asc" }],
    }),
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const propertyOpts = properties.map((p) => ({ value: p.id, label: p.name }));

  const more = extraColumns<(typeof insurances)[number]>([
    { col: "start", label: t("insurance.start"), kind: "date", value: (i) => i.startDate },
    { col: "note", label: t("fields.note"), kind: "text", value: (i) => i.note },
  ], { locale, currency, df });

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("insurance.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("insurance.subtitle")}</p>
        </div>
        {propertyOpts.length > 0 && <InsuranceDialog properties={propertyOpts} />}
      </div>

      <Card>
        <CardContent className="p-0">
          {insurances.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("insurance.empty")}</p>
          ) : (
            <DataTable name="insurance" off={more.off} csvName={t("insurance.title")} defaultSort="end:asc" filters={[{ col: "type", label: t("fields.type"), options: [...new Set(insurances.map((x) => x.type))].map((k) => ({ value: k, label: t(`insuranceType.${k}`) })) }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead fixed col="property">{t("units.property")}</SortHead>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="insurer">{t("insurance.insurer")}</SortHead>
                  <SortHead col="policy">{t("insurance.policyNo")}</SortHead>
                  <SortHead col="premium" firstDir="desc" className="text-right">{t("insurance.premium")}</SortHead>
                  <SortHead col="end">{t("insurance.end")}</SortHead>
                  {more.heads}
                  <SortHead csv={false} className="w-16 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7 + more.off.length}>
                {insurances.map((i) => (
                  <DataRow key={i.id} sort={{ property: i.property.name, type: t(`insuranceType.${i.type}`), insurer: i.insurer, policy: i.policyNo, premium: Number(i.premium), end: i.endDate?.getTime() ?? null, ...more.sort(i) }} search={`${i.property.name} ${t(`insuranceType.${i.type}`)} ${i.insurer} ${i.policyNo ?? ""}`} filter={{ type: i.type }}>
                    <TableCell className="font-medium">{i.property.name}</TableCell>
                    <TableCell col="type">{t(`insuranceType.${i.type}`)}</TableCell>
                    <TableCell col="insurer">{i.insurer}</TableCell>
                    <TableCell col="policy" className="text-muted-foreground">{i.policyNo ?? t("common.none")}</TableCell>
                    <TableCell col="premium" className="text-right">{money(Number(i.premium), locale, currency)}</TableCell>
                    <TableCell col="end">
                      {i.endDate ? (
                        <span className={i.endDate < now ? "text-destructive" : ""}>{date(i.endDate, df)}</span>
                      ) : (
                        <Badge variant="outline">{t("leases.unlimited")}</Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {Number(i.premium) > 0 ? (
                          <form action={bookInsuranceAsCost}>
                            <input type="hidden" name="id" value={i.id} />
                            <Button type="submit" variant="ghost" size="sm" title={t("niche.bookAsCostHint")}>
                              {t("niche.bookAsCost")}
                            </Button>
                          </form>
                        ) : null}
                        {/* Police, Beitragsrechnungen, Schadenschriftverkehr (#99) */}
                        <LinkedDocs link={`insurance:${i.id}`} count={i._count.documents} preset={{ propertyId: i.propertyId, category: "VERTRAG" }} />
                        <InsuranceDialog properties={propertyOpts} insurance={{ ...i, premium: Number(i.premium) }} />
                        <DeleteButton action={deleteInsurance} id={i.id} />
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
