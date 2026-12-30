import { getTenantCurrency } from "@/lib/tenant-currency";
import { accountLabel, accountOptions } from "@/lib/cost-account";
import { assignCostAccount } from "@/server/actions/cost-accounts";
import { AddBookingDialog, BookingList } from "@/components/cost-bookings";
import { getDateLocale } from "@/lib/date-locale";
import { getTranslations, getLocale } from "next-intl/server";
import { CalendarRange, ChevronRight, CircleAlert, FileText, Lock, Printer, TriangleAlert } from "lucide-react";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { computeStatement } from "@/server/statements";
import { statementDiffers, statementFor } from "@/server/statement-runs";
import { costKeyText } from "@/lib/statement-rows";
import { loadLineStates } from "@/server/statement-lines";
import { statementChecks, type StatementCheck } from "@/lib/statement-checks";
import { statementDeadline } from "@/lib/statement-run";
import { StatementLineDialog, StatementRunButtons, type StatementLineInfo } from "@/components/statement-workflow";
import { date as fmtDate, decimal } from "@/lib/format";
import { billingPeriodLabel } from "@/lib/billing-period";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvDate, csvMoney, unitSortKey } from "@/lib/data-table";
import { CostDialog } from "@/components/cost-dialog";
import { CostAmountInput } from "@/components/cost-amount-input";
import { LinkedDocs } from "@/components/document-dialog";
import { DeleteButton } from "@/components/delete-button";
import { copyCostsFromPreviousYear, deleteCost } from "@/server/actions/costs";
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

  // festgeschrieben: Ergebnis aus dem Stand beim Festschreiben; Kosten immer live (Korrekturen sichtbar)
  const [shown, subcommunities, prevRes, buildings] = propertyId
    ? await Promise.all([
        statementFor(tenantId, propertyId, year),
        prisma.subcommunity.findMany({ where: { tenantId, propertyId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
        statementFor(tenantId, propertyId, year - 1),
        prisma.building.findMany({ where: { tenantId, propertyId }, select: { id: true, name: true } }),
      ])
    : [null, [], null, []];
  const st = shown?.st ?? null;
  const run = shown?.run ?? null;
  const live = run && propertyId ? await computeStatement(tenantId, propertyId, year) : st;
  const differs = !!(run && st && live && statementDiffers(st, live));
  const df = await getDateLocale(locale);
  const d = (x: Date | null | undefined) => (x ? fmtDate(x, df) : "");
  const subOpts = subcommunities.map((s) => ({ value: s.id, label: s.name }));
  const subName = new Map(subcommunities.map((s) => [s.id, s.name]));
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  const costRows = live?.costs ?? [];
  const costAccounts = await prisma.costAccount.findMany({ where: { tenantId: user.tenantId }, select: { id: true, number: true, name: true, costType: true, active: true } });
  const lines = st?.units ?? [];
  const totalUmlage = live?.totalUmlage ?? 0;
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const sharesSum = (c: { shares: Record<string, number> }) => Math.round(Object.values(c.shares).reduce((a, x) => a + x, 0) * 100) / 100;
  // Summe der Zeilen gegen die umlagefähigen Kosten (#282, #286): der Rest ist Leerstand und trägt der Vermieter
  const tenantsSum = lines.reduce((a, l) => a + (l.leaseId && !l.flatRate ? l.allocated : 0), 0);
  const resultTotal = st?.totalUmlage ?? 0;
  const checkCost = (c: { type: string; amount: number; umlagefaehig: boolean; serviceStart: Date | null; serviceEnd: Date | null }) => ({
    type: c.type, amount: c.amount, umlagefaehig: c.umlagefaehig, serviceStart: c.serviceStart, serviceEnd: c.serviceEnd,
  });
  const running = !!live && +live.period.end >= +new Date();
  const checks: StatementCheck[] = live
    ? statementChecks({
        costs: live.costs.map(checkCost),
        prevCosts: prevRes?.st.costs.length ? prevRes.st.costs.map(checkCost) : null,
        period: live.period,
        sentAt: run?.sentAt ?? null,
        units: live.units,
      })
    : [];
  const checkText = (c: StatementCheck) => {
    switch (c.code) {
      case "deadlinePassed":
      case "deadlineSoon":
        return t(`statementRun.check.${c.code}`, { date: d(c.params.date), days: c.params.days });
      case "missingType":
        return t("statementRun.check.missingType", { type: t(`costType.${c.params.type}`), prev: money(c.params.prev, locale, currency) });
      case "changedType":
        return t("statementRun.check.changedType", {
          type: t(`costType.${c.params.type}`), prev: money(c.params.prev, locale, currency), now: money(c.params.now, locale, currency),
          pct: `${c.params.pct > 0 ? "+" : ""}${c.params.pct}`,
        });
      case "serviceGap":
        return t("statementRun.check.serviceGap", { type: t(`costType.${c.params.type}`), days: c.params.days, total: c.params.totalDays });
      case "noPrepayment":
        return t("statementRun.check.noPrepayment", { unit: c.params.unit });
      case "movedOut":
        return t("statementRun.check.movedOut", { unit: c.params.unit, date: d(c.params.date) });
    }
  };
  const prevByType = new Map<string, number>();
  for (const c of prevRes?.st.costs ?? []) prevByType.set(c.type, (prevByType.get(c.type) ?? 0) + c.amount);

  // Abschluss je Zeile (nur festgeschrieben): Versand, Nachzahlung, Guthaben, neue Vorauszahlung
  const states = run && st ? await loadLineStates(tenantId, st, run) : new Map();
  const runLineByKey = new Map((run?.lines ?? []).map((l) => [l.key, l]));
  const iso = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
  const lineInfo = (key: string): StatementLineInfo | null => {
    const l = runLineByKey.get(key);
    if (!l || !l.leaseId || l.flatRate) return null;
    const s = states.get(l.id);
    const bal = Number(l.balance);
    const creditText = {
      OFFEN: t("statementRun.creditOpen"),
      VERRECHNET: t("statementRun.creditOffsetOn", { date: d(l.creditSettledAt) }),
      AUSGEZAHLT: t("statementRun.creditPaidOutOn", { date: d(l.creditSettledAt) }),
    };
    return {
      lineId: l.id,
      label: l.label,
      balance: bal,
      balanceText: `${money(Math.abs(bal), locale, currency)} ${bal >= 0 ? t("statements.credit") : t("statements.arrears")}`,
      sentAt: iso(l.sentAt),
      deliveredAt: iso(l.deliveredAt),
      credit: l.creditStatus
        ? {
            status: l.creditStatus,
            settledText: creditText[l.creditStatus],
            candidates: (s?.payoutCandidates ?? []).map((p: { id: string; date: Date; amount: number; counterparty: string | null }) => ({
              id: p.id, text: `${d(p.date)} · ${money(Math.abs(p.amount), locale, currency)}${p.counterparty ? ` · ${p.counterparty}` : ""}`,
            })),
          }
        : null,
      charge:
        bal < 0
          ? {
              text: s?.charge
                ? s.charge.paid >= s.charge.amount - 0.005
                  ? t("statementRun.chargePaid")
                  : t("statementRun.chargeOpen", { open: money(s.charge.amount - s.charge.paid, locale, currency), date: d(s.charge.dueDate) })
                : t("statementRun.chargeNotBooked"),
            }
          : null,
      prepayment: s?.prepayment
        ? {
            hasHeating: s.prepayment.hasHeating,
            current: s.prepayment.current,
            proposal: s.prepayment.proposal,
            defaultFrom: iso(s.prepayment.defaultFrom),
            applied: l.prepaymentNew != null ? t("statementRun.prepaymentDone", { amount: money(Number(l.prepaymentNew), locale, currency), date: d(l.prepaymentFrom) }) : "",
          }
        : null,
    };
  };
  const statusBadges = (key: string) => {
    const l = runLineByKey.get(key);
    if (!l || !l.leaseId || l.flatRate) return null;
    const s = states.get(l.id);
    const bal = Number(l.balance);
    const out: { text: string; tone: "ok" | "open" | "muted"; settle?: boolean }[] = [];
    out.push(l.sentAt || l.deliveredAt ? { text: l.deliveredAt ? t("statementRun.deliveredShort", { date: d(l.deliveredAt) }) : t("statementRun.sentShort", { date: d(l.sentAt) }), tone: "ok" } : { text: t("statementRun.notSent"), tone: "muted" });
    if (bal < 0)
      out.push(
        !s?.charge
          ? { text: t("statementRun.chargeNotBooked"), tone: "open", settle: true }
          : s.charge.paid >= s.charge.amount - 0.005
            ? { text: t("statementRun.chargePaid"), tone: "ok", settle: true }
            : { text: t("statementRun.chargeOpenShort"), tone: "open", settle: true },
      );
    if (l.creditStatus)
      out.push(l.creditStatus === "OFFEN" ? { text: t("statementRun.creditOpen"), tone: "open", settle: true } : { text: t(`statementRun.creditStatus.${l.creditStatus}`), tone: "ok", settle: true });
    if (l.prepaymentNew != null) out.push({ text: t("statementRun.prepaymentShort", { amount: money(Number(l.prepaymentNew), locale, currency) }), tone: "ok" });
    return out;
  };
  // Export je Zeile: Versand, Ausgleich und neue Vorauszahlung in eigenen Spalten statt als Text der Marken
  const lineCsv = (l: (typeof lines)[number]) => {
    const r = runLineByKey.get(l.key);
    const names = l.renterNames.join(", ");
    return [
      // nach Mieterwechsel steht der Mieter mit in der Bezeichnung der Zeile
      names && l.label.endsWith(` · ${names}`) ? l.label.slice(0, -names.length - 3) : l.label, l.renterNames.join(", ") || t("units.vacant"), csvMoney(l.allocated, locale), csvMoney(l.prepayment, locale), l.flatRate ? "" : csvMoney(l.balance, locale),
      t(l.flatRate ? "statements.flatRate" : l.balance >= 0 ? "statements.credit" : "statements.arrears"),
      ...(run
        ? [
            csvDate(r?.sentAt), csvDate(r?.deliveredAt), (statusBadges(l.key) ?? []).filter((b) => b.settle).map((b) => b.text).join(", "),
            r?.prepaymentNew != null ? csvMoney(Number(r.prepaymentNew), locale) : "", csvDate(r?.prepaymentFrom),
          ]
        : []),
    ];
  };
  const deadline = st ? statementDeadline(st.period.end) : null;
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
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" render={<Link href={`/statements/overview?year=${year}`} />}>
          <CalendarRange className="size-4" />
          {t("statementRun.overview")}
        </Button>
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

      {propertyId && st && lines.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <div className="space-y-0.5">
            <p className="flex items-center gap-2 font-medium">
              {run ? <Lock className="size-4" /> : null}
              {run
                ? run.sentAt
                  ? t("statementRun.statusSent", { finalized: d(run.finalizedAt), sent: d(run.sentAt) })
                  : t("statementRun.statusFinal", { date: d(run.finalizedAt) })
                : t("statementRun.statusOpen")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("statementRun.deadline", { date: d(deadline) })}
            </p>
            {differs && (
              <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
                <TriangleAlert className="size-3.5" /> {t("statementRun.differs")}
              </p>
            )}
          </div>
          <StatementRunButtons propertyId={propertyId} year={year} finalized={!!run} />
        </div>
      )}

      {checks.length > 0 && (
        <details open={!running} className="group space-y-1 rounded-lg border p-3 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" />
            {t("statementRun.checksTitle")}
            <Badge variant={checks.some((c) => c.level === "error") ? "destructive" : "secondary"}>{checks.length}</Badge>
          </summary>
          {checks.map((c, i) => (
            <p key={i} className={`flex items-start gap-2 ${c.level === "error" ? "text-destructive" : "text-amber-800 dark:text-amber-300"}`}>
              {c.level === "error" ? <CircleAlert className="mt-0.5 size-4 shrink-0" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
              {checkText(c)}
            </p>
          ))}
        </details>
      )}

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
          <div className="flex flex-wrap justify-end gap-2">
            {propertyId && canWrite && prevRes?.st.costs.some((c) => c.umlagefaehig) && (
              <form action={copyCostsFromPreviousYear}>
                <input type="hidden" name="propertyId" value={propertyId} />
                <input type="hidden" name="year" value={year} />
                <Button type="submit" size="sm" variant="outline" title={t("statements.copyPrevHint")}>{t("statements.copyPrev")}</Button>
              </form>
            )}
            {propertyId && <CostDialog propertyId={propertyId} year={year} subcommunities={subOpts} />}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {costRows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("statements.noCosts")}</p>
          ) : (
            <DataTable id="costs" csvName={t("statements.costs")} csvColumns={[t("fields.type"), t("costAccounts.account"), t("fields.note"), t("statements.internalNote"), t("statements.method"), t("weg.subcommunity"), t("statements.building"), t("statements.unitTypes"), t("statements.umlagefaehig"), t("statements.serviceStart"), t("statements.serviceEnd"), t("fields.amount"), t("csv.fullAmount"), t("statementRun.prevYear"), t("keys.s35aKind"), t("csv.s35aAmount")]} defaultSort="type:asc" filters={[{ col: "umlage", label: t("statements.umlagefaehig"), options: [{ value: "yes", label: t("common.yes") }, { value: "no", label: t("common.no") }] }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead csv={false} className="w-8" />
                  <SortHead col="type">{t("fields.type")}</SortHead>
                  <SortHead col="method">{t("statements.method")}</SortHead>
                  <SortHead col="umlage">{t("statements.umlagefaehig")}</SortHead>
                  <SortHead col="amount" firstDir="desc" className="text-right">{t("fields.amount")}</SortHead>
                  <SortHead col="prev" firstDir="desc" className="text-right">{t("statementRun.prevYear")}</SortHead>
                  <SortHead csv={false} className="w-16 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7}>
                {costRows.map((c) => (
                  <DataRow key={c.id} className={c.fullAmount === 0 ? "opacity-60" : undefined} sort={{ type: `${t(`costType.${c.type}`)} ${c.note ?? ""}`, method: t(`allocationMethod.${c.method}`), umlage: c.umlagefaehig ? 0 : 1, amount: c.amount, prev: costRows.find((x) => x.type === c.type)?.id === c.id ? (prevByType.get(c.type) ?? null) : null }} search={`${t(`costType.${c.type}`)} ${c.note ?? ""} ${t(`allocationMethod.${c.method}`)}`} filter={{ umlage: c.umlagefaehig ? "yes" : "no" }}
                    csv={[
                      t(`costType.${c.type}`), c.account ? accountLabel(c.account) : "", c.note ?? "", c.internalNote ?? "", costKeyText(c, st?.keys, (m) => t(`allocationMethod.${m}`)),
                      (c.subcommunityId && subName.get(c.subcommunityId)) || "", (c.buildingId && buildingName.get(c.buildingId)) || "", c.unitTypes.map((u) => t(`unitType.${u}`)).join(", "),
                      c.umlagefaehig ? t("common.yes") : t("common.no"), csvDate(c.serviceStart), csvDate(c.serviceEnd), csvMoney(c.amount, locale), csvMoney(c.fullAmount, locale), costRows.find((x) => x.type === c.type)?.id === c.id ? csvMoney(prevByType.get(c.type), locale) : "",
                      c.s35aKind ? t(`keys.${c.s35aKind}`) : "", c.s35aKind ? csvMoney(c.s35aAmount, locale) : "",
                    ]}>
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
                      {c.fullAmount === 0 && <span className="block text-xs text-muted-foreground">{t("statements.amountOpen")}</span>}
                      {c.internalNote && <span className="block text-xs text-muted-foreground">{t("statements.internalNote")}: {c.internalNote}</span>}
                      <BookingList bookings={c.bookings} locale={locale} currency={currency} df={df} />
                      {c.serviceShare && (
                        <span className="block text-xs text-muted-foreground">
                          {t("statements.serviceShare", {
                            text: c.serviceShare.text, days: c.serviceShare.days, total: c.serviceShare.totalDays,
                            amount: money(c.fullAmount, locale, currency),
                          })}
                        </span>
                      )}
                      {c.s35aKind && c.s35aAmount ? (
                        <span className="block text-xs text-muted-foreground" data-testid={`s35a-${c.id}`}>
                          {t("statements.s35aLine", { kind: t(`keys.${c.s35aKind}`), amount: money(c.s35aAmount, locale, currency) })}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {costKeyText(c, st?.keys, (m) => t(`allocationMethod.${m}`))}
                      {/* Vergleich der Teil- und Gesamtkosten (#288) */}
                      {c.method === "CUSTOM" && Math.abs(sharesSum(c) - c.fullAmount) >= 0.01 && (
                        <span className="block text-xs text-amber-700 dark:text-amber-400">
                          {t("statements.sharesDiffer", { sum: decimal(sharesSum(c), locale), amount: money(c.fullAmount, locale, currency) })}
                        </span>
                      )}
                      {c.subcommunityId && <span className="text-muted-foreground"> · {subName.get(c.subcommunityId)}</span>}
                      {c.buildingId && <span className="text-muted-foreground"> · {t("statements.onlyBuilding", { name: buildingName.get(c.buildingId) ?? "?" })}</span>}
                      {c.unitTypes.length > 0 && (
                        <span className="text-muted-foreground"> · {c.unitTypes.map((u) => t(`unitType.${u}`)).join(", ")}</span>
                      )}
                    </TableCell>
                    <TableCell>{c.umlagefaehig ? t("common.yes") : t("common.no")}</TableCell>
                    <TableCell className="text-right">
                      {/* Festanteile ohne Werte brauchen den Dialog */}
                      {canWrite && !c.bookings.length && !c.serviceShare && !(c.method === "CUSTOM" && !Object.keys(c.shares).length) ? (
                        <CostAmountInput key={c.fullAmount} id={c.id} amount={c.fullAmount} label={t("fields.amount")} />
                      ) : (
                        money(c.amount, locale, currency)
                      )}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {/* Vorjahr je Kostenart, einmal je Art (erste Position) */}
                      {costRows.find((x) => x.type === c.type)?.id === c.id && prevByType.has(c.type) ? money(prevByType.get(c.type)!, locale, currency) : ""}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        {/* Rechnungen zur Position (#99) */}
                        <LinkedDocs link={`cost:${c.id}`} count={c.documentCount} preset={{ propertyId, category: "RECHNUNG" }} />
                        <AddBookingDialog costEntryId={c.id} />
                        <CostDialog propertyId={propertyId} year={c.year} subcommunities={subOpts} cost={{ ...c, amount: c.fullAmount }} />
                        <DeleteButton action={deleteCost} id={c.id} />
                      </div>
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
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
            <DataTable id="lines" csvName={t("statements.title")} csvColumns={[t("leases.unit"), t("units.tenant"), t("statements.allocated"), t("statements.prepayment"), t("statements.balance"), t("statements.result"), ...(run ? [t("statementRun.sentAt"), t("statementRun.deliveredAt"), t("statementRun.settleCol"), t("statementRun.prepayment"), t("csv.prepaymentFrom")] : [])]} defaultSort="unit:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="unit">{t("leases.unit")}</SortHead>
                  <SortHead col="tenant">{t("units.tenant")}</SortHead>
                  <SortHead col="allocated" firstDir="desc" className="text-right">{t("statements.allocated")}</SortHead>
                  <SortHead col="prepay" firstDir="desc" className="text-right">{t("statements.prepayment")}</SortHead>
                  <SortHead col="balance" firstDir="desc" className="text-right">{t("statements.balance")}</SortHead>
                  {run && <SortHead>{t("statementRun.status")}</SortHead>}
                  <SortHead csv={false} className="w-20" />
                </TableRow>
              </TableHeader>
              <DataBody colSpan={run ? 7 : 6}>
                {lines.map((l) => (
                  <DataRow key={l.key} sort={{ unit: unitSortKey("", l.label), tenant: l.renterNames.join(", ") || null, allocated: l.allocated, prepay: l.prepayment, balance: l.flatRate ? null : l.balance }} search={`${l.label} ${l.renterNames.join(" ")}`} csv={lineCsv(l)}>
                    <TableCell className="font-medium">{l.label}</TableCell>
                    <TableCell>{l.renterNames.join(", ") || <span className="text-muted-foreground">{t("units.vacant")}</span>}</TableCell>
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
                    {run && (
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {statusBadges(l.key)?.map((b, i) => (
                            <Badge key={i} variant={b.tone === "open" ? "destructive" : b.tone === "ok" ? "secondary" : "outline"} className="font-normal">
                              {b.text}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="flex justify-end">
                      {(() => {
                        const info = lineInfo(l.key);
                        return info ? <StatementLineDialog info={info} /> : null;
                      })()}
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
                      </div>
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
          {lines.length > 0 && resultTotal !== 0 && (
            <dl className="ml-auto grid w-fit grid-cols-[auto_auto] gap-x-6 gap-y-1 p-4 text-sm tabular-nums" data-testid="statement-sums">
              <dt className="text-muted-foreground">{t("statements.sumTenants")}</dt>
              <dd className="text-right">{money(tenantsSum, locale, currency)}</dd>
              <dt className="text-muted-foreground">{t("statements.sumLandlord")}</dt>
              <dd className="text-right">{money(resultTotal - tenantsSum, locale, currency)}</dd>
              <dt className="font-medium">{t("statements.total")}</dt>
              <dd className="text-right font-medium">{money(resultTotal, locale, currency)}</dd>
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
