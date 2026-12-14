import { getTenantCurrency } from "@/lib/tenant-currency";
import { accountLabel, accountOptions } from "@/lib/cost-account";
import { assignCostAccount } from "@/server/actions/cost-accounts";
import { AddBookingDialog, BookingList } from "@/components/cost-bookings";
import { getDateLocale } from "@/lib/date-locale";
import { getTranslations, getLocale } from "next-intl/server";
import { FileText, Printer, TriangleAlert } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { computeStatement } from "@/server/statements";
import { billingPeriodLabel } from "@/lib/billing-period";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  const df = await getDateLocale(locale);
  const costAccounts = await prisma.costAccount.findMany({ where: { tenantId: user.tenantId }, select: { id: true, number: true, name: true, costType: true, active: true } });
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
              <option key={y} value={y}>{billingPeriodLabel(y, st?.period.startMonth ?? 1)}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">
          {t("common.search")}
        </Button>
        {st && <p className="pb-2 text-xs text-muted-foreground">{t("statements.period", { text: st.period.text })}</p>}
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>{t("fields.type")}</TableHead>
                  <TableHead>{t("statements.method")}</TableHead>
                  <TableHead>{t("statements.umlagefaehig")}</TableHead>
                  <TableHead className="text-right">{t("fields.amount")}</TableHead>
                  <TableHead className="w-16 text-right">{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {costRows.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      {/* Mehrfachauswahl für „Konto zuweisen“ (#203) */}
                      <input type="checkbox" name="ids" value={c.id} form="bulk-account" className="size-4" aria-label={t("costAccounts.select")} />
                    </TableCell>
                    <TableCell>
                      {c.account ? (
                        <>
                          {accountLabel(c.account)} <span className="text-muted-foreground">({t(`costType.${c.type}`)})</span>
                        </>
                      ) : (
                        t(`costType.${c.type}`)
                      )}
                      {c.note ? ` · ${c.note}` : ""}
                      <BookingList bookings={c.bookings} locale={locale} currency={currency} df={df} />
                      {c.serviceShare && (
                        <span className="block text-xs text-muted-foreground">
                          {t("statements.serviceShare", {
                            text: c.serviceShare.text, days: c.serviceShare.days, total: c.serviceShare.totalDays,
                            amount: money(c.fullAmount, locale, currency),
                          })}
                        </span>
                      )}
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
                        <AddBookingDialog costEntryId={c.id} />
                        <CostDialog propertyId={propertyId} year={c.year} subcommunities={subOpts} cost={{ ...c, amount: c.fullAmount }} />
                        <DeleteButton action={deleteCost} id={c.id} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {costRows.length > 0 && (
            <form id="bulk-account" action={assignCostAccount} className="flex flex-wrap items-center justify-end gap-2 border-t p-3">
              <select name="account" required defaultValue="" className="h-8 rounded-md border bg-transparent px-2 text-sm" aria-label={t("costAccounts.account")}>
                <option value="" disabled>
                  {t("costAccounts.account")}
                </option>
                {accountOptions(costAccounts, (k) => t(`costType.${k}`)).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="outline" type="submit">
                {t("costAccounts.bulkAssign")}
              </Button>
            </form>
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
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("leases.unit")}</TableHead>
                  <TableHead className="text-right">{t("statements.allocated")}</TableHead>
                  <TableHead className="text-right">{t("statements.prepayment")}</TableHead>
                  <TableHead className="text-right">{t("statements.balance")}</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.key}>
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
