import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { FileText, Printer, TriangleAlert } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { computeStatement } from "@/server/statements";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { unitSortKey } from "@/lib/data-table";
import { CostDialog } from "@/components/cost-dialog";
import { LinkedDocs } from "@/components/document-dialog";
import { DeleteButton } from "@/components/delete-button";
import { deleteCost } from "@/server/actions/costs";
import { StatementActions } from "@/components/statement-actions";
import { StatementLetterDialog } from "@/components/letter-dialogs";
import { configuredProviders } from "@/server/letters";
import { ExplainStatement } from "@/components/explain-statement";

export default async function StatementsPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; year?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const tenantId = user.tenantId;

  const properties = await prisma.property.findMany({
    where: { tenantId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });

  const propertyId = sp.propertyId || properties[0]?.id;
  const year = Number(sp.year) || new Date().getFullYear();

  const [st, subcommunities] = propertyId
    ? await Promise.all([
        computeStatement(tenantId, propertyId, year),
        prisma.subcommunity.findMany({ where: { tenantId, propertyId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
      ])
    : [null, []];
  const subOpts = subcommunities.map((s) => ({ value: s.id, label: s.name }));
  const subName = new Map(subcommunities.map((s) => [s.id, s.name]));
  const costRows = st?.costs ?? [];
  const lines = st?.units ?? [];
  const totalUmlage = st?.totalUmlage ?? 0;
  const years = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
  // Kürzungsrechte des Mieters sichtbar machen: Heizkosten ohne Verbrauch (#126), ohne CO2-Ausweis (#125)
  const costName = (id: string) => {
    const c = costRows.find((x) => x.id === id);
    return c ? `${t(`costType.${c.type}`)}${c.note ? ` (${c.note})` : ""}` : id;
  };
  const fallbackCosts = [...new Set(lines.flatMap((l) => l.items.filter((i) => i.fallback).map((i) => i.costId)))].map(costName);
  const co2Missing = costRows
    .filter((c) => c.umlagefaehig && (c.type === "HEIZUNG" || c.type === "WARMWASSER") && c.co2Cost == null && !c.externalProvider)
    .map((c) => costName(c.id));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("statements.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("statements.subtitle")}</p>
        </div>
        {propertyId && costRows.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            // PDF statt Druckansicht (#102): Übersicht + Einzelabrechnung je Mietverhältnis (#94)
            render={<a href={`/api/statements/pdf?propertyId=${propertyId}&year=${year}`} target="_blank" rel="noopener noreferrer" />}
          >
            <Printer className="size-4" />
            {t("print.printPdf")}
          </Button>
        )}
      </div>

      {/* Selektor */}
      <form className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("statements.selectProperty")}</label>
          <select name="propertyId" defaultValue={propertyId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("statements.year")}</label>
          <select name="year" defaultValue={year} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">
          {t("common.search")}
        </Button>
      </form>

      {(fallbackCosts.length > 0 || co2Missing.length > 0) && (
        <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {fallbackCosts.length > 0 && (
            <p className="flex items-start gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> {t("statements.fallbackWarning", { costs: fallbackCosts.join(", ") })}</p>
          )}
          {co2Missing.length > 0 && (
            <p className="flex items-start gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> {t("statements.co2Missing", { costs: co2Missing.join(", ") })}</p>
          )}
        </div>
      )}

      {/* Kosten */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">
            {t("statements.costs")} · {t("statements.total")}: {money(totalUmlage, locale, currency)}
          </CardTitle>
          {propertyId && <CostDialog propertyId={propertyId} year={year} subcommunities={subOpts} />}
        </CardHeader>
        <CardContent className="p-0">
          {costRows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("statements.noCosts")}</p>
          ) : (
            <DataTable id="costs" csvName={t("statements.costs")} defaultSort="type:asc" filters={[{ col: "umlage", label: t("statements.umlagefaehig"), options: [{ value: "yes", label: t("common.yes") }, { value: "no", label: t("common.no") }] }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="method">{t("statements.method")}</SortHead>
                  <SortHead col="umlage">{t("statements.umlagefaehig")}</SortHead>
                  <SortHead col="amount" firstDir="desc" className="text-right">{t("fields.amount")}</SortHead>
                  <SortHead csv={false} className="w-16 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {costRows.map((c) => (
                  <DataRow key={c.id} sort={{ type: `${t(`costType.${c.type}`)} ${c.note ?? ""}`, method: t(`allocationMethod.${c.method}`), umlage: c.umlagefaehig ? 0 : 1, amount: c.amount }} search={`${t(`costType.${c.type}`)} ${c.note ?? ""} ${t(`allocationMethod.${c.method}`)}`} filter={{ umlage: c.umlagefaehig ? "yes" : "no" }}>
                    <TableCell>
                      {t(`costType.${c.type}`)}
                      {c.note ? ` · ${c.note}` : ""}
                    </TableCell>
                    <TableCell>
                      {t(`allocationMethod.${c.method}`)}
                      {c.subcommunityId && <span className="text-muted-foreground"> · {subName.get(c.subcommunityId)}</span>}
                      {c.unitTypes.length > 0 && (
                        <span className="text-muted-foreground"> · {c.unitTypes.map((u) => t(`unitType.${u}`)).join(", ")}</span>
                      )}
                    </TableCell>
                    <TableCell>{c.umlagefaehig ? t("common.yes") : t("common.no")}</TableCell>
                    <TableCell className="text-right">{money(c.amount, locale, currency)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        {/* Rechnungen zur Position (#99) */}
                        <LinkedDocs link={`cost:${c.id}`} count={c.documentCount} preset={{ propertyId, category: "RECHNUNG" }} />
                        <CostDialog propertyId={propertyId} year={year} subcommunities={subOpts} cost={c} />
                        <DeleteButton action={deleteCost} id={c.id} />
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

      {/* Ergebnis */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">{t("statements.result")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("statements.hint")}</p>
          </div>
          {propertyId && lines.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <ExplainStatement propertyId={propertyId} year={year} />
              <StatementActions propertyId={propertyId} year={year} />
              <StatementLetterDialog propertyId={propertyId} year={year} providers={await configuredProviders(tenantId)} />
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {lines.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("statements.noUnits")}</p>
          ) : (
            <DataTable id="lines" csvName={t("statements.title")} defaultSort="unit:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="unit">{t("leases.unit")}</SortHead>
                  <SortHead col="allocated" firstDir="desc" className="text-right">{t("statements.allocated")}</SortHead>
                  <SortHead col="prepay" firstDir="desc" className="text-right">{t("statements.prepayment")}</SortHead>
                  <SortHead col="balance" firstDir="desc" className="text-right">{t("statements.balance")}</SortHead>
                  <SortHead className="w-12" />
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {lines.map((l) => (
                  <DataRow key={l.key} sort={{ unit: unitSortKey("", l.label), allocated: l.allocated, prepay: l.prepayment, balance: l.flatRate ? null : l.balance }} search={l.label}>
                    <TableCell className="font-medium">{l.label}</TableCell>
                    <TableCell className="text-right">{money(l.allocated, locale, currency)}</TableCell>
                    <TableCell className="text-right">{money(l.prepayment, locale, currency)}</TableCell>
                    <TableCell className="text-right">
                      {l.flatRate ? (
                        <Badge variant="outline">{t("statements.flatRate")}</Badge>
                      ) : (
                        <Badge variant={l.balance >= 0 ? "secondary" : "destructive"}>
                          {money(l.balance, locale, currency)} · {l.balance >= 0 ? t("statements.credit") : t("statements.arrears")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      {l.leaseId && !l.flatRate && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t("statements.singlePdf")}
                          title={t("statements.singlePdf")}
                          render={
                            <a
                              href={`/api/statements/pdf?propertyId=${propertyId}&year=${year}&key=${l.key}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            />
                          }
                        >
                          <FileText className="size-4" />
                        </Button>
                      )}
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
