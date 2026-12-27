import { getTranslations } from "next-intl/server";
import { FileText, ListChecks } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { money, date } from "@/lib/format";
import { cn } from "@/lib/utils";
import { INVOICE_SELECT, paymentChoices } from "@/lib/invoice-match";
import { setInvoiceDone } from "@/server/actions/invoices";
import { InvoicePaid } from "@/components/invoice-actions";
import { accountOptions } from "@/lib/cost-account";
import { senderMatches } from "@/lib/inbound-import";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// Rechnungen (Belege per Mail): offen / bezahlt.

const FILTERS = ["open", "paid", "all"] as const;
type Filter = (typeof FILTERS)[number];

export async function InvoiceOverview({ tenantId, filter: raw, locale, currency, df }: {
  tenantId: string; filter?: string; locale: string; currency: string; df: Parameters<typeof date>[1];
}) {
  const t = await getTranslations();
  const filter: Filter = (FILTERS as readonly string[]).includes(raw ?? "") ? (raw as Filter) : "open";
  const open = { payments: { none: {} }, invoiceDoneAt: null };
  const [docs, openSum, allAccounts, partners, costAccounts, typeLabel, rules] = await Promise.all([
    prisma.document.findMany({
      where: { tenantId, invoiceDue: { not: null }, ...(filter === "open" ? open : filter === "paid" ? { OR: [{ payments: { some: {} } }, { invoiceDoneAt: { not: null } }] } : {}) },
      select: {
        ...INVOICE_SELECT, invoiceCurrency: true, invoiceDoneAt: true, property: { select: { name: true } },
        payments: { select: { id: true, date: true }, orderBy: { date: "asc" } },
        costEntry: { select: { partnerEntry: { select: { partner: { select: { person: { select: { firstName: true, lastName: true } } } } } } } },
        inboundAttachments: { select: { inboundEmail: { select: { fromAddress: true } } }, take: 1 },
      },
      orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
      take: 300,
    }),
    prisma.document.aggregate({ where: { tenantId, invoiceDue: { not: null }, ...open }, _sum: { invoiceDue: true }, _count: true }),
    prisma.account.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.propertyPartner.findMany({ where: { tenantId }, select: { id: true, person: { select: { firstName: true, lastName: true } } } }),
    prisma.costAccount.findMany({ where: { tenantId }, select: { id: true, number: true, name: true, costType: true, active: true } }),
    getTranslations("costType"),
    prisma.inboundRule.findMany({ where: { tenantId, accountId: { not: null } }, select: { sender: true, accountId: true } }),
  ]);
  const person = (x: { firstName: string | null; lastName: string }) => [x.firstName, x.lastName].filter(Boolean).join(" ");
  const accountOpts = allAccounts.map((a) => ({ value: a.id, label: a.name }));
  const partnerOpts = partners.map((p) => ({ value: p.id, label: person(p.person) }));
  const costOpts = accountOptions(costAccounts, typeLabel);
  const ruleAccount = (from?: string) => (from ? rules.find((r) => senderMatches(r.sender, from))?.accountId : null);
  const todayIso = new Date().toISOString().slice(0, 10);
  const today = new Date();
  const m = (x: unknown, c?: string | null) => money(Number(x), locale, c ?? currency);
  const day = (d: Date | null) => (d ? date(d, df) : "");
  const rows = await Promise.all(
    docs.map(async (d) => {
      const paid = d.payments[0];
      const isOpen = !paid && !d.invoiceDoneAt;
      const choices = isOpen ? await paymentChoices(tenantId, d) : [];
      const candidate = choices[0]?.fits ? choices[0] : null;
      const paymentOpts = choices.map((p) => ({ value: p.id, label: [day(p.date), m(p.amount), p.counterparty, p.reference].filter(Boolean).join(" · ").slice(0, 120) }));
      return { d, paid, isOpen, candidate, paymentOpts, overdue: isOpen && !!d.invoiceDueDate && d.invoiceDueDate < today };
    }),
  );
  const filterHref = (f: Filter) => `/finances?tab=invoices${f === "open" ? "" : `&inv=${f}`}`;

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t("invoices.title")}</CardTitle>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" render={<Link href="/finances/review" />} data-testid="inv-review">
              <ListChecks className="size-4" />
              {t("nav.review")}
            </Button>
            <div className="flex rounded-lg border p-0.5 text-xs">
              {FILTERS.map((f) => (
                <Link key={f} href={filterHref(f)} className={cn("rounded-md px-2 py-1", f === filter ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>
                  {t(`invoices.filter.${f}`)}
                </Link>
              ))}
            </div>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{t("invoices.openSum", { count: openSum._count, amount: m(openSum._sum.invoiceDue ?? 0) })}</p>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t(`invoices.empty.${filter}`)}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("invoices.invoice")}</TableHead>
                <TableHead className="text-right">{t("fields.amount")}</TableHead>
                <TableHead>{t("invoices.due")}</TableHead>
                <TableHead>{t("invoices.service")}</TableHead>
                <TableHead>{t("invoices.status")}</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ d, paid, isOpen, candidate, paymentOpts, overdue }) => (
                <TableRow key={d.id} data-testid={`inv-${d.id}`}>
                  <TableCell className="max-w-72 whitespace-normal">
                    <a href={`/api/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium hover:underline">
                      <FileText className="size-4 shrink-0 text-muted-foreground" />
                      {d.invoiceSeller || d.name}
                    </a>
                    <span className="block text-xs text-muted-foreground">
                      {[d.invoiceNo && `Nr. ${d.invoiceNo}`, d.invoiceDate && day(d.invoiceDate), d.property?.name].filter(Boolean).join(" · ")}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{m(d.invoiceDue, d.invoiceCurrency)}</TableCell>
                  <TableCell className={cn(overdue && "font-medium text-destructive")}>{day(d.invoiceDueDate) || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{d.invoiceFrom && d.invoiceTo ? `${day(d.invoiceFrom)} – ${day(d.invoiceTo)}` : "—"}</TableCell>
                  <TableCell className="whitespace-normal text-xs">
                    {paid ? (
                      <Link href={`/finances/review?id=${paid.id}`} className="text-emerald-700 hover:underline dark:text-emerald-400">{t("invoices.paidOn", { date: day(paid.date) })}</Link>
                    ) : d.invoiceDoneAt ? (
                      <span className="text-muted-foreground">
                        {d.costEntry?.partnerEntry
                          ? t("invoices.advancedBy", { name: person(d.costEntry.partnerEntry.partner.person), date: day(d.invoiceDoneAt) })
                          : t("invoices.doneNoPayment")}
                      </span>
                    ) : (
                      <span className="flex flex-col gap-0.5">
                        {d.invoiceDebit && <Badge variant="outline" className="w-fit">{t("invoices.debit")}</Badge>}
                        {candidate ? (
                          <Link href={`/finances/review?id=${candidate.id}`} className="font-medium text-amber-700 hover:underline dark:text-amber-400">
                            {t("invoices.fitsPayment", { date: day(candidate.date) })}
                          </Link>
                        ) : (
                          <span className={overdue ? "text-destructive" : "text-muted-foreground"}>{t(overdue ? "invoices.overdue" : "invoices.open")}</span>
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                      {isOpen && (
                        <InvoicePaid
                          id={d.id} title={d.invoiceSeller ?? d.name} amount={Number(d.invoiceDue).toFixed(2).replace(".", ",")}
                          date={d.invoiceDueDate && d.invoiceDueDate.toISOString().slice(0, 10) < todayIso ? d.invoiceDueDate.toISOString().slice(0, 10) : todayIso}
                          payments={paymentOpts} accounts={accountOpts} partners={partnerOpts} costAccounts={costOpts}
                          account={(() => { const a = ruleAccount(d.inboundAttachments[0]?.inboundEmail.fromAddress); return a ? `acc:${a}` : ""; })()}
                        />
                      )}
                      {d.invoiceDoneAt && !paid && !d.costEntry?.partnerEntry && (
                        <form action={setInvoiceDone}>
                          <input type="hidden" name="id" value={d.id} />
                          <input type="hidden" name="done" value="" />
                          <Button type="submit" size="sm" variant="ghost" className="h-8 px-2 text-xs">{t("invoices.reopen")}</Button>
                        </form>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
