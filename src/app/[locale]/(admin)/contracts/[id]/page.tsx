import { AlertTriangle, ArrowLeft, Mail, Phone, Globe, TrendingUp } from "lucide-react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DeleteButton } from "@/components/delete-button";
import { LinkedDocs } from "@/components/document-dialog";
import { NoteCards, NoteDialog } from "@/components/notes";
import { ContractDialog } from "@/components/contracts";
import { deleteContract } from "@/server/actions/contracts";
import { amountHistory, noticeDeadline, paymentOverdue } from "@/lib/contracts";
import { accountLabel, numbered, parseAccountChoice } from "@/lib/cost-account";
import { loadCostTypes } from "@/server/cost-types";

/** Vertrag: Stammdaten und Kontakt, Zahlungen mit Betragsverlauf, Regeln, Unterlagen und Notizen. */
export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const c = await prisma.contract.findFirst({
    where: { id, tenantId: user.tenantId },
    include: {
      property: { select: { id: true, name: true } },
      contractor: true,
      payments: { where: { splitFromId: null }, orderBy: { date: "desc" }, select: { id: true, date: true, amount: true, direction: true, reference: true, expectedAmount: true } },
      rules: { select: { id: true, name: true, expectedAmount: true, active: true } },
      notes: { include: { _count: { select: { documents: true } } }, orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }] },
      _count: { select: { documents: true } },
    },
  });
  if (!c) notFound();
  const m = (x: number) => money(x, locale, currency);
  const pays = c.payments.map((p) => ({ ...p, amount: Number(p.amount) * (p.direction === "EINGANG" ? -1 : 1) }));
  const history = amountHistory(pays.map((p) => ({ date: p.date, amount: p.amount })));
  const overdue = paymentOverdue(c, pays[0]?.date ?? null, new Date());
  const notice = noticeDeadline(c.endDate, c.noticeMonths);
  // Konto laut Kontenplan mit Nummer
  let account: string | null = null;
  const choice = c.accountChoice ? parseAccountChoice(c.accountChoice) : null;
  if (choice && "accountId" in choice) {
    const a = await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId: user.tenantId }, select: { number: true, name: true } });
    account = a ? accountLabel(a) : null;
  } else if (choice) {
    const types = await loadCostTypes(user.tenantId);
    account = numbered(types.find((x) => x.type === choice.type)?.number, t(`costType.${choice.type}`));
  }
  const facts: [string, React.ReactNode][] = [
    [t("contracts.customerNo"), c.customerNo],
    [t("contracts.contractNo"), c.contractNo],
    [t("contracts.iban"), c.iban && <span className="font-mono">{c.iban}</span>],
    [t("contracts.amount"), c.amount != null && `${m(Number(c.amount))}${c.interval ? ` · ${t(`contracts.every.${c.interval}`)}` : ""}`],
    [t("contracts.start"), c.startDate && date(c.startDate, df)],
    [t("contracts.end"), c.endDate && date(c.endDate, df)],
    [t("contracts.noticeBy"), notice && `${date(notice, df)}${c.noticeMonths ? ` (${t("contracts.noticeMonthsShort", { n: c.noticeMonths })})` : ""}`],
    [t("costAccounts.account"), account],
    [t("rentComponent.note"), c.note],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" render={<Link href={c.property ? `/properties/${c.property.id}/contracts` : "/contracts"} />}>
            <ArrowLeft className="size-4" />
            {c.property ? c.property.name : t("contracts.title")}
          </Button>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight" data-testid="contract-title">
            {c.name}
            <Badge variant="outline">{t(`contracts.kinds.${c.kind}`)}</Badge>
            {!c.active && <Badge variant="secondary">{t("contracts.inactive")}</Badge>}
          </h1>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-1">
            <ContractDialog tenantId={user.tenantId} contract={c} />
            <DeleteButton action={deleteContract} id={c.id} redirectTo={c.property ? `/properties/${c.property.id}/contracts` : "/contracts"} />
          </div>
        )}
      </div>

      {overdue && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="contract-overdue">
          <AlertTriangle className="size-4 text-amber-600" />
          {t("contracts.overdue", { date: pays[0] ? date(pays[0].date, df) : "–" })}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("contracts.data")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[10rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              {facts.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("contracts.provider")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm" data-testid="contract-contact">
            {c.contractor ? (
              <>
                <Link href={`/contractors/${c.contractor.id}`} className="font-medium hover:underline">{c.contractor.name}</Link>
                {c.contractor.trade && <div className="text-muted-foreground">{c.contractor.trade}</div>}
                {c.contractor.address && <div className="whitespace-pre-line">{c.contractor.address}</div>}
                {c.contractor.phone && <a href={`tel:${c.contractor.phone}`} className="flex items-center gap-1.5 hover:underline"><Phone className="size-3.5" />{c.contractor.phone}</a>}
                {c.contractor.email && <a href={`mailto:${c.contractor.email}`} className="flex items-center gap-1.5 hover:underline"><Mail className="size-3.5" />{c.contractor.email}</a>}
                {c.contractor.website && <a href={c.contractor.website} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:underline"><Globe className="size-3.5" />{c.contractor.website}</a>}
              </>
            ) : (
              <p className="text-muted-foreground">–</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("contracts.payments")}</CardTitle>
            <Badge variant="secondary">{pays.length}</Badge>
          </CardHeader>
          <CardContent className="max-h-96 overflow-y-auto p-0">
            {pays.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">{t("contracts.noPayments")}</p>
            ) : (
              <Table data-testid="contract-payments">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("fields.date")}</TableHead>
                    <TableHead>{t("review.reference")}</TableHead>
                    <TableHead className="text-right">{t("fields.amount")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pays.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="tabular-nums">{date(p.date, df)}</TableCell>
                      <TableCell className="max-w-80 truncate text-muted-foreground">{p.reference ?? "–"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m(p.amount)}
                        {p.expectedAmount != null && <AlertTriangle className="ml-1 inline size-3.5 text-amber-600" aria-label={t("review.expected", { amount: m(Number(p.expectedAmount)) })} />}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><TrendingUp className="size-4" />{t("contracts.history")}</CardTitle>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <p className="text-sm text-muted-foreground">–</p>
              ) : (
                <ul className="space-y-1 text-sm" data-testid="contract-history">
                  {history.map((h) => (
                    <li key={+h.date} className="flex justify-between gap-2">
                      <span className="tabular-nums text-muted-foreground">{t("contracts.since", { date: date(h.date, df) })}</span>
                      <span className="tabular-nums">
                        {m(h.amount)}
                        {h.change != null && <span className={h.change > 0 ? "ml-1 text-red-600" : "ml-1 text-emerald-600"}>{h.change > 0 ? "+" : ""}{h.change} %</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">{t("documents.title")}</CardTitle>
              <LinkedDocs link={`contract:${c.id}`} count={c._count.documents} preset={{ propertyId: c.property?.id ?? null, category: "VERTRAG" }} />
            </CardHeader>
            {c.rules.length > 0 && (
              <CardContent className="space-y-1 text-sm">
                <div className="text-xs font-medium text-muted-foreground">{t("expenseRule.title")}</div>
                {c.rules.map((r) => (
                  <div key={r.id} className={r.active ? undefined : "opacity-60"}>
                    {r.name}
                    {r.expectedAmount != null && <span className="text-muted-foreground"> · {m(Number(r.expectedAmount))}</span>}
                  </div>
                ))}
              </CardContent>
            )}
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("notes.title")}</CardTitle>
          {canWrite && <NoteDialog preset={{ propertyId: c.property?.id ?? null, contractId: c.id }} />}
        </CardHeader>
        <CardContent>
          <NoteCards canWrite={canWrite} notes={c.notes.map((n) => ({ ...n, documentCount: n._count.documents }))} />
        </CardContent>
      </Card>
    </div>
  );
}
