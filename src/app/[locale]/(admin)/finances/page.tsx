import { supportsEuroExports } from "@/lib/currency";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { chargeOpen, chargePaid, isWaived, smallRests } from "@/lib/charge-open";
import { monthTotals } from "@/lib/open-items";
import { ResumeButton, WaiveDialog } from "@/components/waive-dialog";
import { BankConnectButton, SyncAllButton } from "@/components/bank-sync";
import { Pager } from "@/components/pager";
import type { Prisma } from "@prisma/client";
import { compareSortValues, parseSort, unitSortKey, type SortValue } from "@/lib/data-table";
import { cn } from "@/lib/utils";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { Flag, Download, Printer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import {
  AccountDialog,
  GenerateDialog,
  ChargeDialog,
  PaymentDialog,
  MandateDialog,
  CamtDialog,
} from "@/components/finance-dialogs";
import { ExpenseRulesCard } from "@/components/expense-rules";
import { DeleteButton } from "@/components/delete-button";
import { DunningDialog } from "@/components/dunning-dialog";
import { configuredProviders } from "@/server/letters";
import { PaymentEditDialog } from "@/components/payment-dialog-edit";
import { summarizeTransactions, txnWhere, type TxnFilter } from "@/lib/transactions";
import { deleteCharge, deleteAccount, deleteMandate, deletePayment, seedDefaultAccounts } from "@/server/actions/finances";
import { deleteBankLink } from "@/server/actions/banking";
import { PartnerAssignDialog, partnerOptions } from "@/components/property-partners";
import { deletePartnerEntry } from "@/server/actions/partners";
import { CostAccountsTab } from "@/components/cost-accounts";
import { EaTab } from "@/components/ea-overview";
import { OpenItemsByLease } from "@/components/open-items-by-lease";
import { reviewWhere } from "@/server/payment-review";

// Finanzen in Reitern (#53), lange Listen seitenweise.
const TABS = ["charges", "payments", "accounts", "mandates", "recurring", "chart", "ea", "io"] as const;
type Tab = (typeof TABS)[number];
const PAGE_SIZE = 50;

// Sortierbare Spalten der Kontobewegungen → Prisma-Sortierung (auf dem Server, über alle Seiten)
const PAYMENT_ORDER: Record<string, (dir: "asc" | "desc") => Prisma.PaymentOrderByWithRelationInput> = {
  date: (dir) => ({ date: dir }),
  account: (dir) => ({ account: { name: dir } }),
  counterparty: (dir) => ({ counterparty: { sort: dir, nulls: "last" } }),
  reference: (dir) => ({ reference: { sort: dir, nulls: "last" } }),
  amount: (dir) => ({ amount: dir }),
};

type ChargeRow = {
  c: { period: Date; dueDate: Date; type: string; amount: unknown; lease: { unit: { label: string; building: { property: { name: string } } } } | null };
  open: number;
  status: string;
};
// Sortierwerte der Sollstellungen
const CHARGE_SORT: Record<string, (r: ChargeRow) => SortValue> = {
  period: (r) => r.c.period.getTime(),
  type: (r) => r.c.type,
  unit: (r) => (r.c.lease ? unitSortKey(r.c.lease.unit.building.property.name, r.c.lease.unit.label) : null),
  amount: (r) => Number(r.c.amount),
  open: (r) => r.open,
  due: (r) => r.c.dueDate.getTime(),
  status: (r) => ["OVERDUE", "OPEN", "PARTIAL", "WAIVED", "PAID"].indexOf(r.status),
};

export default async function FinancesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; type?: string; lease?: string; year?: string; by?: string; tab?: string; page?: string; sort?: string; prop?: string; y?: string; g?: string } & TxnFilter>;
}) {
  const sp = await searchParams;
  // Such-/Filterkriterien der Transaktionen (#62)
  const txnFilter: TxnFilter = { acc: sp.acc, from: sp.from, to: sp.to, min: sp.min, max: sp.max, dir: sp.dir, q: sp.q, flag: sp.flag, month: sp.month };
  const txnFiltered = Object.values(txnFilter).some(Boolean);
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "charges";
  const page = Math.max(1, Number(sp.page) || 1);
  // Sortierung per Spaltenkopf (DataTable im Server-Modus), gilt über alle Seiten
  const sort = parseSort(sp.sort);
  const paySort = sort && PAYMENT_ORDER[sort.col] ? sort : { col: "date", dir: "desc" as const };
  // Standard: nur Unbezahltes (offen, teilweise, überfällig); „ALL“ zeigt auch Bezahltes
  const statusFilter = sp.status || "UNPAID";
  const typeFilter = sp.type ?? "";
  const leaseFilter = sp.lease ?? "";
  const yearFilter = sp.year ?? "";
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;
  const payWhere = { tenantId, ...txnWhere(txnFilter) };
  const letterProviders = await configuredProviders(tenantId); // Mahnung per Brief (#78)

  const [charges, accounts, mandates, leases, persons, bankConnector, bankLinks, payments, paymentCount, paymentSums, allDocuments, unassigned] = await Promise.all([
    prisma.charge.findMany({
      where: { tenantId },
      include: {
        payments: { select: { amount: true } },
        dunnings: { select: { level: true } },
        lease: { include: { unit: { include: { building: { include: { property: true } } } }, renters: { include: { person: true } } } },
      },
      orderBy: [{ dueDate: "desc" }],
    }),
    prisma.account.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.sepaMandate.findMany({ where: { tenantId }, include: { person: true }, orderBy: { createdAt: "desc" } }),
    prisma.lease.findMany({ where: { tenantId }, include: { unit: { include: { building: { include: { property: true } } } } } }),
    prisma.person.findMany({ where: { tenantId }, orderBy: [{ lastName: "asc" }] }),
    prisma.bankConnector.findUnique({ where: { tenantId } }),
    prisma.bankLink.findMany({ where: { tenantId }, include: { account: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
    // Kontobewegungen (Zahlungen) inkl. Konto, zugeordneter Sollstellung und Belegen (#23).
    prisma.payment.findMany({
      where: payWhere,
      include: {
        account: { select: { name: true } },
        // Mieter der Sollstellung als Gegenseite für manuell erfasste Zahlungen (#60)
        charge: { select: { type: true, lease: { select: { id: true, unit: { select: { label: true } }, renters: { select: { person: { select: { firstName: true, lastName: true } } } } } } } },
        documents: { select: { id: true, name: true } },
        // Aufteilung (#106): alle Teile der ursprünglichen Buchung für die Zuordnung im Dialog
        splits: { select: { amount: true, chargeId: true } },
        splitFrom: { select: { amount: true, chargeId: true, splits: { select: { amount: true, chargeId: true } } } },
        // Gesellschafter-Buchung (Issue 05): Einlage, Entnahme oder Erstattung
        partnerEntry: { select: { id: true, type: true, partner: { select: { person: { select: { firstName: true, lastName: true } } } } } },
      },
      orderBy: [PAYMENT_ORDER[paySort.col](paySort.dir), { date: "desc" }, { id: "asc" }],
      skip: tab === "payments" ? (page - 1) * PAGE_SIZE : 0,
      take: tab === "payments" ? PAGE_SIZE : 0,
    }),
    prisma.payment.count({ where: payWhere }),
    prisma.payment.groupBy({ by: ["direction"], where: payWhere, _sum: { amount: true } }),
    prisma.document.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { createdAt: "desc" } }),
    // Nicht zugeordnete Eingänge (Bank-Sync/Import) zum Zuordnen an einer Sollstellung (#106).
    // ponytail: die neuesten 300; ältere über die Suche in Kontobewegungen + Bearbeiten.
    prisma.payment.findMany({
      where: { tenantId, direction: "EINGANG", chargeId: null },
      select: { id: true, date: true, amount: true, counterparty: true, reference: true },
      orderBy: { date: "desc" },
      take: 300,
    }),
  ]);
  // Ein-/Ausgang/Saldo über alle Kontobewegungen, nicht nur die aktuelle Seite.
  const txnSummary = summarizeTransactions(
    paymentSums.map((g) => ({ direction: g.direction, amount: Number(g._sum.amount ?? 0) })),
  );
  const isAdmin = user.role === "ADMIN";
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const linkByAccount = new Map(bankLinks.map((l) => [l.accountId, l]));

  const now = new Date();
  const rows = charges.map((c) => {
    const paid = chargePaid(c);
    const open = chargeOpen(c);
    let status: "OPEN" | "PARTIAL" | "PAID" | "OVERDUE" | "WAIVED";
    if (isWaived(c)) status = "WAIVED";
    else if (open <= 0.001) status = "PAID";
    else if (c.dueDate < now) status = "OVERDUE";
    else status = paid > 0 ? "PARTIAL" : "OPEN";
    const dunLevel = c.dunnings.reduce((m, d) => Math.max(m, d.level), 0);
    return { c, paid, open, status, dunLevel };
  });
  const totalOpen = rows.reduce((a, r) => a + Math.max(0, r.open), 0);
  const STATUSES = ["OPEN", "PARTIAL", "PAID", "OVERDUE", "WAIVED"];
  const unpaid = (r: { status: string }) => r.status !== "PAID" && r.status !== "WAIVED";
  const CHARGE_TYPES = ["MIETE", "NEBENKOSTEN", "HAUSGELD", "KAUTION", "SONSTIGES"];
  const years = [...new Set(charges.map((c) => c.period.getUTCFullYear()))].sort((a, b) => b - a);
  const visibleRows = rows.filter(
    (r) =>
      (statusFilter === "ALL" || (statusFilter === "UNPAID" ? unpaid(r) : r.status === statusFilter)) &&
      (!typeFilter || r.c.type === typeFilter) &&
      (!leaseFilter || r.c.leaseId === leaseFilter) &&
      (!yearFilter || r.c.period.getUTCFullYear() === Number(yearFilter)),
  );
  // Sortierung der Sollstellungen im Speicher (Status und Offen werden berechnet); Standard: Fälligkeit, neueste zuerst
  const chargeSort = sort && CHARGE_SORT[sort.col] ? sort : null;
  if (chargeSort) {
    const key = CHARGE_SORT[chargeSort.col];
    visibleRows.sort((a, b) => compareSortValues(key(a), key(b), chargeSort.dir));
  }
  // ponytail: Status wird je Sollstellung berechnet, daher Filter + Seiten im Speicher; Spalten in DB, wenn das zu groß wird.
  const chargePages = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE));
  const pagedRows = visibleRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const paymentPages = Math.max(1, Math.ceil(paymentCount / PAGE_SIZE));
  // automatisch übernommene ohne Abweichung zählen nicht als „zu prüfen“ (eigene Liste)
  const toReview = tab === "payments" ? await prisma.payment.count({ where: reviewWhere(tenantId, "open") }) : 0;
  // Standard: je Mieter zusammengefasst; mit Filter, Sortierung oder „Einzeln“ jede Sollstellung für sich
  const grouped = !(sp.by === "charge" || sp.status || sp.type || sp.lease || sp.year || sp.sort || sp.page);
  const filters = { status: statusFilter, type: typeFilter, lease: leaseFilter, year: yearFilter };
  const href = (to: Tab, p = 1, keepFilters = false) => {
    const q = new URLSearchParams();
    if (to !== "charges") q.set("tab", to);
    if (keepFilters) for (const [k, v] of Object.entries(to === "payments" ? txnFilter : filters)) if (v) q.set(k, v);
    if (keepFilters && sp.sort) q.set("sort", sp.sort);
    if (p > 1) q.set("page", String(p));
    const qs = q.toString();
    return qs ? `/finances?${qs}` : "/finances";
  };

  const accountOpts = accounts.map((a) => ({ value: a.id, label: a.name }));
  const leaseOpts = leases.map((l) => ({
    value: l.id,
    label: `${l.unit.building.property.name} · ${l.unit.label}`,
  }));
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));
  // Je Sollstellung: passende Beträge zuerst, sonst neueste zuerst (#106).
  const unassignedFor = (open: number) =>
    [...unassigned]
      .sort((a, b) => Number(Math.abs(Number(b.amount) - open) < 0.005) - Number(Math.abs(Number(a.amount) - open) < 0.005))
      .map((p) => ({
        value: p.id,
        label: [date(p.date, df), money(Number(p.amount), locale, currency), p.counterparty, p.reference].filter(Boolean).join(" · "),
      }));
  // Offene Sollstellungen als Ziel beim Bearbeiten einer Kontobewegung (#106).
  const chargeLabel = (c: (typeof charges)[number]) =>
    [
      date(c.period, df),
      c.lease ? `${c.lease.unit.building.property.name} · ${c.lease.unit.label}` : null,
      t(`chargeType.${c.type}`),
      money(Number(c.amount), locale, currency),
    ].filter(Boolean).join(" · ");
  // Zuordnung einer Buchung (#106): alle Teile der ursprünglichen Buchung; offener Betrag je
  // Sollstellung ohne den Anteil dieser Buchung, damit er beim Bearbeiten wieder verfügbar ist.
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const partnerOpts = tab === "payments" ? await partnerOptions(tenantId) : [];
  const familyOf = (p: (typeof payments)[number]) => {
    const parts = p.splitFrom ? [p.splitFrom, ...p.splitFrom.splits] : [p, ...p.splits];
    const byCharge = new Map<string, number>();
    for (const x of parts) if (x.chargeId) byCharge.set(x.chargeId, (byCharge.get(x.chargeId) ?? 0) + Number(x.amount));
    return {
      total: r2(parts.reduce((s, x) => s + Number(x.amount), 0)),
      allocations: [...byCharge].map(([chargeId, amount]) => ({ chargeId, amount: r2(amount) })),
    };
  };
  const chargeTargetsFor = (allocations: { chargeId: string; amount: number }[]) => {
    const mine = new Map(allocations.map((a) => [a.chargeId, a.amount]));
    return rows
      .filter((r) => r.status !== "PAID" || mine.has(r.c.id))
      // bereits zugeordnete zuerst, dann älteste Fälligkeit
      .sort((a, b) => Number(mine.has(b.c.id)) - Number(mine.has(a.c.id)) || a.c.dueDate.getTime() - b.c.dueDate.getTime())
      .map((r) => ({ value: r.c.id, label: chargeLabel(r.c), open: r2(Math.max(0, r.status === "WAIVED" ? Number(r.c.amount) - r.paid : r.open) + (mine.get(r.c.id) ?? 0)) }));
  };

  const filterCls = "flex h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";
  const statusVariant = (s: string) =>
    s === "PAID" ? "secondary" : s === "OVERDUE" ? "destructive" : "outline";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("finances.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("finances.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <GenerateDialog />
          <ChargeDialog leases={leaseOpts} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b">
        <div className="flex flex-wrap gap-1">
          {TABS.map((tb) => (
            <Link
              key={tb}
              href={href(tb)}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                tab === tb ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`finances.tab_${tb}`)}
            </Link>
          ))}
        </div>
        <span className="pb-2 text-sm text-muted-foreground">
          {t("finances.totalOpen")}: <span className="font-semibold text-foreground">{money(totalOpen, locale, currency)}</span>
        </span>
      </div>

      {tab === "charges" && grouped && (
        <OpenItemsByLease
          rows={rows.filter(unpaid)}
          small={smallRests(rows.map((r) => ({
            id: r.c.id, group: r.c.leaseId && `${r.c.leaseId}|${+r.c.period}`, type: r.c.type, due: Number(r.c.amount), open: r.open, overdue: r.status === "OVERDUE",
          }))).map((i) => i.id)}
          totals={monthTotals(rows.map((r) => ({ key: r.c.leaseId ?? "", month: r.c.period.toISOString().slice(0, 7), type: r.c.type, due: Number(r.c.amount), paid: r.paid })))}
          waived={rows.filter((r) => r.status === "WAIVED").length} canWrite={canWrite}
          locale={locale} currency={currency} df={df}
        />
      )}
      {tab === "charges" && !grouped && (
        <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-3 text-base">
            {t("finances.openItems")}
            <Button size="sm" variant="ghost" render={<Link href="/finances" />} data-testid="open-by-lease">{t("finances.byLease")}</Button>
          </CardTitle>
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="tab" value="charges" />
            <select
              name="status"
              defaultValue={statusFilter}
              className="flex h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
            >
              <option value="UNPAID">{t("finances.statusUNPAID")}</option>
              <option value="ALL">{t("finances.allStatus")}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>{t(`finances.status${s}`)}</option>
              ))}
            </select>
            <select
              name="type"
              defaultValue={typeFilter}
              className="flex h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
            >
              <option value="">{t("finances.allTypes")}</option>
              {CHARGE_TYPES.map((s) => (
                <option key={s} value={s}>{t(`chargeType.${s}`)}</option>
              ))}
            </select>
            <select
              name="lease"
              defaultValue={leaseFilter}
              className="flex h-8 max-w-48 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
            >
              <option value="">{t("finances.allLeases")}</option>
              {leaseOpts.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <select
              name="year"
              defaultValue={yearFilter}
              className="flex h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
            >
              <option value="">{t("finances.allYears")}</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
          </form>
        </CardHeader>
        <CardContent className="p-0">
          {visibleRows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("finances.noOpenItems")}</p>
          ) : (
            <DataTable server defaultSort="due:desc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="period" firstDir="desc">{t("finances.period")}</SortHead>
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="unit">{t("leases.unit")}</SortHead>
                  <SortHead col="amount" firstDir="desc" className="text-right">{t("fields.amount")}</SortHead>
                  <SortHead col="open" firstDir="desc" className="text-right">{t("finances.open")}</SortHead>
                  <SortHead col="due" firstDir="desc">{t("finances.due")}</SortHead>
                  <SortHead col="status">{t("leases.status")}</SortHead>
                  <SortHead csv={false} className="w-32 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={8}>
                {pagedRows.map(({ c, paid, open, status, dunLevel }) => (
                  <DataRow key={c.id} sort={{}}>
                    <TableCell>{date(c.period, df)}</TableCell>
                    <TableCell>
                      {t(`chargeType.${c.type}`)}
                      {c.description && <div className="text-xs text-muted-foreground">{c.description}</div>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {c.lease ? (
                        <div className="flex flex-col">
                          <Link
                            href={`/units/${c.lease.unit.id}`}
                            className="font-medium text-foreground hover:underline"
                          >
                            {c.lease.unit.building.property.name} · {c.lease.unit.label}
                          </Link>
                          {c.lease.renters.length > 0 && (
                            <Link href={`/leases/${c.leaseId}`} className="text-xs hover:underline">
                              {c.lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ")}
                            </Link>
                          )}
                        </div>
                      ) : (
                        t("common.none")
                      )}
                    </TableCell>
                    <TableCell className="text-right">{money(Number(c.amount), locale, currency)}</TableCell>
                    <TableCell className={cn("text-right", status === "WAIVED" && "text-muted-foreground")}>
                      {money(status === "WAIVED" ? Number(c.amount) - paid : Math.max(0, open), locale, currency)}
                    </TableCell>
                    <TableCell>{date(c.dueDate, df)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Badge variant={statusVariant(status)}>{t(`finances.status${status}`)}</Badge>
                        {dunLevel > 0 && <Badge variant="outline">M{dunLevel}</Badge>}
                      </div>
                      {status === "WAIVED" && (
                        <div className="mt-1 max-w-56 whitespace-normal text-xs text-muted-foreground">
                          {[money(Number(c.amount) - paid, locale, currency), c.waivedNote].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <PaymentDialog chargeId={c.id} defaultAmount={Math.max(0, open)} accounts={accountOpts} existing={unassignedFor(open)} />
                        {status === "OVERDUE" && dunLevel < 3 && (
                          <DunningDialog
                            chargeId={c.id}
                            renterName={
                              c.lease?.renters[0]
                                ? `${c.lease.renters[0].person.firstName} ${c.lease.renters[0].person.lastName}`.trim()
                                : ""
                            }
                            hasEmail={!!c.lease?.renters[0]?.person.email}
                            providers={letterProviders}
                          />
                        )}
                        {dunLevel > 0 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t("print.printPdf")}
                            render={<a href={`/api/dunning/${c.id}/pdf`} target="_blank" rel="noopener noreferrer" />}
                          >
                            <Printer className="size-4" />
                          </Button>
                        )}
                        <ChargeDialog
                          charge={{
                            id: c.id,
                            period: c.period.toISOString().slice(0, 10),
                            dueDate: c.dueDate.toISOString().slice(0, 10),
                            amount: String(c.amount),
                            description: c.description,
                          }}
                        />
                        {canWrite && unpaid({ status }) && (
                          <WaiveDialog
                            icon label={t("finances.waive")} testId={`waive-open-${c.id}`} total={{ locale, currency }}
                            items={[{ id: c.id, label: chargeLabel(c), open, amount: money(open, locale, currency), checked: true }]}
                          />
                        )}
                        {canWrite && status === "WAIVED" && <ResumeButton id={c.id} />}
                        <DeleteButton action={deleteCharge} id={c.id} />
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
      <Pager page={page} pages={chargePages} href={(p) => href("charges", p, true)} />
        </>
      )}
      {tab === "payments" && (
        <>
      {/* Kontobewegungen (#23) */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">{t("finances.transactions")}</CardTitle>
            {toReview > 0 && (
              <Button size="sm" data-testid="review-start" render={<Link href="/finances/review" />}>
                {t("review.start")} <Badge variant="secondary">{toReview}</Badge>
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("finances.transIn")}: {money(txnSummary.inTotal, locale, currency)} · {t("finances.transOut")}:{" "}
            {money(txnSummary.outTotal, locale, currency)} · {t("finances.transNet")}: {money(txnSummary.net, locale, currency)}
            {txnFiltered && ` · ${t("finances.txnFound", { count: paymentCount })}`}
          </p>
          {/* Suche & Filter (#62); GET-Formular, Filter stehen in der URL */}
          <form className="flex flex-wrap items-center gap-2 pt-2">
            <input type="hidden" name="tab" value="payments" />
            <input
              name="q"
              defaultValue={txnFilter.q}
              placeholder={t("finances.txnSearch")}
              className={cn(filterCls, "w-56")}
            />
            <select name="acc" defaultValue={txnFilter.acc ?? ""} className={cn(filterCls, "max-w-44")}>
              <option value="">{t("finances.allAccounts")}</option>
              {accountOpts.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <select name="dir" defaultValue={txnFilter.dir ?? ""} className={filterCls}>
              <option value="">{t("finances.allDirections")}</option>
              <option value="EINGANG">{t("finances.transIn")}</option>
              <option value="AUSGANG">{t("finances.transOut")}</option>
            </select>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <input type="date" name="from" defaultValue={txnFilter.from} aria-label={t("finances.dateFrom")} title={t("finances.dateFrom")} className={filterCls} />
              –
              <input type="date" name="to" defaultValue={txnFilter.to} aria-label={t("finances.dateTo")} title={t("finances.dateTo")} className={filterCls} />
            </span>
            <label className="flex items-center gap-1 text-xs text-muted-foreground">
              {t("finances.forMonth")}
              <input type="month" name="month" defaultValue={txnFilter.month} className={filterCls} />
            </label>
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <input name="min" inputMode="decimal" defaultValue={txnFilter.min} placeholder={t("finances.amountMin")} className={cn(filterCls, "w-24")} />
              –
              <input name="max" inputMode="decimal" defaultValue={txnFilter.max} placeholder={t("finances.amountMax")} className={cn(filterCls, "w-24")} />
            </span>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="flag" value="1" defaultChecked={txnFilter.flag === "1"} className="size-4 accent-primary" />
              {t("review.view.flagged")}
            </label>
            <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
            {txnFiltered && (
              <Button size="sm" variant="ghost" render={<Link href={href("payments")} />}>
                {t("finances.resetFilters")}
              </Button>
            )}
          </form>
        </CardHeader>
        <CardContent className="p-0">
          {paymentCount === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {txnFiltered ? t("finances.noTxnMatch") : t("finances.noTransactions")}
            </p>
          ) : (
            <DataTable server defaultSort="date:desc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="date" firstDir="desc">{t("fields.date")}</SortHead>
                  <SortHead col="account">{t("finances.account")}</SortHead>
                  <SortHead col="counterparty">{t("finances.counterparty")}</SortHead>
                  <SortHead col="reference">{t("finances.reference")}</SortHead>
                  <SortHead col="amount" firstDir="desc" className="text-right">{t("fields.amount")}</SortHead>
                  <SortHead>{t("documents.title")}</SortHead>
                  <SortHead csv={false} className="w-20 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7}>
                {payments.map((p) => (
                  <DataRow key={p.id} sort={{}}>
                    <TableCell>{date(p.date, df)}</TableCell>
                    <TableCell className="text-muted-foreground">{p.account?.name ?? t("common.none")}</TableCell>
                    <TableCell className="max-w-56 whitespace-normal break-words">
                      {p.counterparty ||
                        p.charge?.lease?.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ") ||
                        "—"}
                      {p.charge?.lease && (
                        <Link href={`/leases/${p.charge.lease.id}`} className="block text-xs text-muted-foreground hover:underline" data-testid={`pay-lease-${p.id}`}>
                          {t("leases.unit")} {p.charge.lease.unit.label}
                        </Link>
                      )}
                      {p.counterpartyIban && (
                        <span className="block font-mono text-xs text-muted-foreground">{p.counterpartyIban}</span>
                      )}
                    </TableCell>
                    <TableCell
                      className="max-w-[28rem] whitespace-normal break-words text-muted-foreground"
                      title={p.reference || undefined}
                    >
                      {p.reference || (p.charge ? t(`chargeType.${p.charge.type}`) : "")}
                      {p.note ? <span className="mt-0.5 block text-xs italic">{p.note}</span> : null}
                      {p.flaggedAt ? (
                        <Link href={`/finances/review?view=flagged&id=${p.id}`} className="mt-0.5 flex items-start gap-1 text-xs font-medium text-orange-700 hover:underline dark:text-orange-400" data-testid={`pay-flag-${p.id}`}>
                          <Flag className="mt-0.5 size-3.5 shrink-0" />
                          {[[t("review.view.flagged"), p.flagDueAt && date(p.flagDueAt, df)].filter(Boolean).join(" · "), p.flagNote].filter(Boolean).join(": ")}
                        </Link>
                      ) : (
                        p.flagNote && <span className="mt-0.5 block text-xs italic">{p.flagNote}</span>
                      )}
                      {p.partnerEntry && (
                        <Badge variant="outline" className="mt-0.5 flex w-fit">
                          {t(`partners.type.${p.partnerEntry.type}`)} ·{" "}
                          {[p.partnerEntry.partner.person.firstName, p.partnerEntry.partner.person.lastName].filter(Boolean).join(" ")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className={`text-right font-medium ${p.direction === "EINGANG" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
                      {p.direction === "EINGANG" ? "+" : "−"}
                      {money(Number(p.amount), locale, currency)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.documents.length > 0 ? (
                        <span className="flex flex-col gap-0.5">
                          {p.documents.map((d) => (
                            <a
                              key={d.id}
                              href={`/api/documents/${d.id}`}
                              className="truncate text-xs hover:underline"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {d.name}
                            </a>
                          ))}
                        </span>
                      ) : (
                        <span className="text-xs">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <PaymentEditDialog
                          payment={{ id: p.id, note: p.note, documentIds: p.documents.map((d) => d.id), ...familyOf(p) }}
                          documents={allDocuments}
                          charges={p.direction === "EINGANG" ? chargeTargetsFor(familyOf(p).allocations) : undefined}
                          currency={currency}
                        />
                        {p.partnerEntry ? (
                          <DeleteButton action={deletePartnerEntry} id={p.partnerEntry.id} label={t("partners.unassign")} description={t("partners.unassignDesc")} />
                        ) : (
                          !p.chargeId && !p.splitFrom && p.splits.length === 0 && partnerOpts.length > 0 && (
                            <PartnerAssignDialog paymentId={p.id} direction={p.direction} partners={partnerOpts} />
                          )
                        )}
                        <DeleteButton action={deletePayment} id={p.id} />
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
      <Pager page={page} pages={paymentPages} href={(p) => href("payments", p, true)} />
        </>
      )}
      {tab === "accounts" && (
        <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="text-base">{t("finances.accounts")}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <AccountDialog />
            {bankConnector && <BankConnectButton />}
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {!bankConnector && (
            <p className="text-xs text-muted-foreground">
              {t("bank.notConfiguredHint")}{" "}
              {isAdmin && (
                <Link href="/settings" className="underline">
                  {t("settings.title")}
                </Link>
              )}
            </p>
          )}
          {accounts.length === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{t("finances.noAccounts")}</p>
              <form action={seedDefaultAccounts}>
                <Button type="submit" variant="outline" size="sm">{t("finances.seedAccounts")}</Button>
              </form>
            </div>
          ) : (
            accounts.map((a) => {
              const link = linkByAccount.get(a.id);
              return (
                <div key={a.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                  <div className="min-w-0 text-sm">
                    <span className="font-medium">{a.name}</span>
                    <span className="text-muted-foreground"> · {t(`accountType.${a.type}`)}</span>
                    {link && (
                      <Badge variant="secondary" className="ml-2">
                        {t("bank.linked")}
                      </Badge>
                    )}
                    {a.iban ? <div className="text-xs text-muted-foreground">{a.iban}</div> : null}
                    {link && (
                      <div className="text-xs text-muted-foreground">
                        {link.aspspName} · {link.lastSyncAt ? `${t("bank.lastSync")}: ${date(link.lastSyncAt, df)}` : t("bank.neverSynced")}
                      </div>
                    )}
                  </div>
                  {/* Kontostand laut Bank (#57) */}
                  {a.balance != null && (
                    <div className="ml-auto text-right">
                      <div className={cn("font-semibold", Number(a.balance) < 0 && "text-destructive")}>{money(Number(a.balance), locale, currency)}</div>
                      {a.balanceAt && <div className="text-xs text-muted-foreground">{t("bank.balanceAt", { date: date(a.balanceAt, df) })}</div>}
                    </div>
                  )}
                  <div className="flex shrink-0 items-center gap-1">
                    <AccountDialog account={{ id: a.id, name: a.name, type: a.type, iban: a.iban }} />
                    {/* Papierkorb: verbundenes Konto → Verbindung trennen, manuelles Konto → löschen (#53) */}
                    {link ? (
                      <DeleteButton action={deleteBankLink} id={link.id} label={t("bank.unlink")} description={t("bank.unlinkDesc")} />
                    ) : (
                      <DeleteButton action={deleteAccount} id={a.id} />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
        </>
      )}
      {tab === "mandates" && (
        <>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("finances.mandates")}</CardTitle>
            <MandateDialog persons={personOpts} />
          </CardHeader>
          <CardContent className="space-y-2">
            {mandates.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("finances.noMandates")}</p>
            ) : (
              mandates.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <div className="text-sm">
                    <span className="font-medium">
                      {m.person.firstName} {m.person.lastName}
                    </span>
                    <div className="text-xs text-muted-foreground">
                      {m.iban} · {m.mandateRef}
                    </div>
                  </div>
                  <DeleteButton action={deleteMandate} id={m.id} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
        </>
      )}
      {tab === "io" && (
        <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("finances.importExport")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-start gap-2">
          {bankLinks.length > 0 && <SyncAllButton />}
            <CamtDialog accounts={accountOpts} />
            {supportsEuroExports(currency) ? (
              <>
                <Button size="sm" variant="outline" render={<a href="/api/export/datev" />}>
                  <Download className="size-4" />
                  {t("finances.datevExport")}
                </Button>
                <Button size="sm" variant="outline" render={<a href="/api/export/sepa" />}>
                  <Download className="size-4" />
                  {t("finances.sepaExport")}
                </Button>
              </>
            ) : (
              <p className="basis-full text-sm text-muted-foreground">{t("finances.eurExportsUnavailable")}</p>
            )}
            <Button size="sm" variant="outline" render={<a href="/api/export/openitems" />}>
              <Download className="size-4" />
              {t("finances.openItemsCsv")}
            </Button>
        </CardContent>
      </Card>
        </>
      )}
      {tab === "recurring" && <ExpenseRulesCard tenantId={tenantId} currency={currency} />}
      {/* Kontenplan und Einnahmen-Ausgaben-Übersicht (#202) */}
      {tab === "chart" && <CostAccountsTab tenantId={tenantId} />}
      {tab === "ea" && <EaTab tenantId={tenantId} propertyId={sp.prop} year={sp.y} group={sp.g} locale={locale} currency={currency} df={df} />}
    </div>
  );
}
