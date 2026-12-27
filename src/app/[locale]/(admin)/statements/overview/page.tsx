import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { date as fmtDate, money } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { statementFor } from "@/server/statement-runs";
import { loadLineStates, type LineState } from "@/server/statement-lines";
import { statementDeadline } from "@/lib/statement-run";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * Jahresübersicht der Betriebskostenabrechnungen über alle Objekte: Stand je Objekt (Entwurf,
 * festgeschrieben, versendet, Frist), offene Nachzahlungen und Guthaben, Kostenanteil des Eigentümers
 * (Leerstand, nicht umlagefähige Kosten, CO2-Anteil) und alle Mietverhältnisse in einer Liste.
 */
export default async function StatementOverviewPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const tenantId = user.tenantId;
  const year = Number(sp.year) || new Date().getFullYear() - 1;
  const years = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
  const m = (n: number) => money(n, locale, currency);
  const d = (x: Date | null | undefined) => (x ? fmtDate(x, df) : "");
  const now = new Date();

  const properties = await prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const rows = await Promise.all(
    properties.map(async (p) => {
      const { st, run } = await statementFor(tenantId, p.id, year);
      const states: Map<string, LineState> = run ? await loadLineStates(tenantId, st, run) : new Map();
      return { p, st, run, states };
    }),
  );

  type UnitRow = {
    key: string; propertyId: string; property: string; unit: string; renters: string; allocated: number; prepayment: number; balance: number;
    sent: string; settle: { text: string; open: boolean } | null; prepaymentNew: string;
  };
  const unitRows: UnitRow[] = [];
  const sums = { arrears: 0, arrearsOpen: 0, credit: 0, creditOpen: 0, owner: 0, done: 0, withCosts: 0 };

  const propRows = rows.map(({ p, st, run, states }) => {
    const lineByKey = new Map((run?.lines ?? []).map((l) => [l.key, l]));
    let arrears = 0, arrearsOpen = 0, credit = 0, creditOpen = 0;
    for (const u of st.units) {
      if (!u.leaseId || u.flatRate) continue;
      const l = lineByKey.get(u.key);
      const s = l ? states.get(l.id) : undefined;
      let settle: UnitRow["settle"] = null;
      if (u.balance < 0) {
        arrears += -u.balance;
        const open = s?.charge ? Math.max(0, s.charge.amount - s.charge.paid) : -u.balance;
        arrearsOpen += open;
        settle = !s?.charge
          ? { text: t("statementRun.chargeNotBooked"), open: true }
          : open < 0.005
            ? { text: s.charge.waived > 0.004 ? t("finances.monthWaived", { amount: m(s.charge.waived) }) : t("statementRun.chargePaid"), open: false }
            : { text: t("statementRun.chargeOpen", { open: m(open), date: d(s.charge.dueDate) }), open: true };
      } else if (u.balance > 0) {
        credit += u.balance;
        const status = l?.creditStatus ?? "OFFEN";
        if (status === "OFFEN") creditOpen += u.balance;
        settle = { text: status === "OFFEN" ? t("statementRun.creditOpen") : t(`statementRun.creditStatus.${status}`), open: status === "OFFEN" };
      }
      unitRows.push({
        key: `${p.id}:${u.key}`, propertyId: p.id, property: p.name, unit: u.label, renters: u.renterNames.join(", "),
        allocated: u.allocated, prepayment: u.prepayment, balance: u.balance,
        sent: l?.deliveredAt ? t("statementRun.deliveredShort", { date: d(l.deliveredAt) }) : l?.sentAt ? t("statementRun.sentShort", { date: d(l.sentAt) }) : "",
        settle,
        prepaymentNew: l?.prepaymentNew != null ? t("statementRun.prepaymentDone", { amount: m(Number(l.prepaymentNew)), date: d(l.prepaymentFrom) }) : "",
      });
    }
    // Eigentümeranteil: Leerstand, nicht umlagefähige Kosten, CO2-Anteil Vermieter
    const vacancy = st.units.filter((u) => !u.leaseId).reduce((s, u) => s + u.allocated, 0);
    const nonRecoverable = st.costs.filter((c) => !c.umlagefaehig).reduce((s, c) => s + c.amount, 0);
    const co2 = st.co2.reduce((s, c) => s + c.landlordAmount, 0);
    const owner = vacancy + nonRecoverable + co2;
    const deadline = statementDeadline(st.period.end);
    const hasCosts = st.costs.length > 0;
    sums.arrears += arrears; sums.arrearsOpen += arrearsOpen; sums.credit += credit; sums.creditOpen += creditOpen; sums.owner += owner;
    if (hasCosts) sums.withCosts++;
    if (run?.sentAt) sums.done++;
    return { p, st, run, arrears, arrearsOpen, credit, creditOpen, vacancy, nonRecoverable, co2, owner, deadline, hasCosts };
  });

  const status = (r: (typeof propRows)[number]) =>
    !r.hasCosts
      ? { text: t("statementRun.noCosts"), variant: "outline" as const }
      : r.run?.sentAt
        ? { text: t("statementRun.sentShort", { date: d(r.run.sentAt) }), variant: "secondary" as const }
        : r.run
          ? { text: t("statementRun.finalShort"), variant: "secondary" as const }
          : { text: t("statementRun.draft"), variant: "outline" as const };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("statementRun.overviewTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("statementRun.overviewSubtitle")}</p>
        </div>
        <Button variant="outline" size="sm" render={<Link href={`/statements?year=${year}`} />}>
          <ArrowLeft className="size-4" />
          {t("statements.title")}
        </Button>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label htmlFor="ov-year" className="text-xs text-muted-foreground">{t("statements.year")}</label>
          <select id="ov-year" name="year" defaultValue={year} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: t("statementRun.kpiSent"), value: `${sums.done} / ${sums.withCosts}` },
          { label: t("statementRun.kpiArrears"), value: m(sums.arrearsOpen), sub: t("statementRun.kpiOf", { total: m(sums.arrears) }) },
          { label: t("statementRun.kpiCredit"), value: m(sums.creditOpen), sub: t("statementRun.kpiOf", { total: m(sums.credit) }) },
          { label: t("statementRun.kpiOwner"), value: m(sums.owner) },
        ].map((k) => (
          <Card key={k.label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="text-xl font-semibold tabular-nums">{k.value}</p>
              {k.sub && <p className="text-xs text-muted-foreground">{k.sub}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("statementRun.byProperty")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("statements.selectProperty")}</TableHead>
                <TableHead>{t("statementRun.period")}</TableHead>
                <TableHead>{t("statementRun.status")}</TableHead>
                <TableHead>{t("statementRun.deadlineCol")}</TableHead>
                <TableHead className="text-right">{t("statements.total")}</TableHead>
                <TableHead className="text-right">{t("statementRun.arrearsCol")}</TableHead>
                <TableHead className="text-right">{t("statementRun.creditCol")}</TableHead>
                <TableHead className="text-right">{t("statementRun.ownerCol")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {propRows.map((r) => {
                const s = status(r);
                const late = r.hasCosts && !r.run?.sentAt && r.deadline < now;
                return (
                  <TableRow key={r.p.id}>
                    <TableCell className="font-medium">
                      <Link className="hover:underline" href={`/statements?propertyId=${r.p.id}&year=${year}`}>{r.p.name}</Link>
                    </TableCell>
                    <TableCell>{r.st.period.text}</TableCell>
                    <TableCell><Badge variant={s.variant}>{s.text}</Badge></TableCell>
                    <TableCell className={late ? "font-medium text-destructive" : ""}>{d(r.deadline)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m(r.st.totalUmlage)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {m(r.arrears)}
                      {r.arrearsOpen > 0.005 && (
                        <span className="block text-xs text-muted-foreground">{t("statementRun.openAmount", { amount: m(r.arrearsOpen) })}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {m(r.credit)}
                      {r.creditOpen > 0.005 && <span className="block text-xs text-muted-foreground">{t("statementRun.openAmount", { amount: m(r.creditOpen) })}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums" title={t("statementRun.ownerTitle", { vacancy: m(r.vacancy), nonRecoverable: m(r.nonRecoverable), co2: m(r.co2) })}>
                      {m(r.owner)}
                      <span className="block text-xs text-muted-foreground">
                        {t("statementRun.ownerSplit", { vacancy: m(r.vacancy), nonRecoverable: m(r.nonRecoverable) })}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("statementRun.byUnit")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          {unitRows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("statements.noUnits")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("statements.selectProperty")}</TableHead>
                  <TableHead>{t("leases.unit")}</TableHead>
                  <TableHead className="text-right">{t("statements.allocated")}</TableHead>
                  <TableHead className="text-right">{t("statements.prepayment")}</TableHead>
                  <TableHead className="text-right">{t("statements.balance")}</TableHead>
                  <TableHead>{t("statementRun.sentCol")}</TableHead>
                  <TableHead>{t("statementRun.settleCol")}</TableHead>
                  <TableHead>{t("statementRun.prepayment")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unitRows.map((u) => (
                  <TableRow key={u.key}>
                    <TableCell>{u.property}</TableCell>
                    <TableCell className="font-medium">
                      {u.unit}
                      {u.renters && !u.unit.includes(u.renters) && <span className="block text-xs font-normal text-muted-foreground">{u.renters}</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{m(u.allocated)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m(u.prepayment)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${u.balance < 0 ? "text-destructive" : ""}`}>{m(u.balance)}</TableCell>
                    <TableCell className="text-sm">{u.sent || <span className="text-muted-foreground">{t("statementRun.notSent")}</span>}</TableCell>
                    <TableCell>{u.settle && <Badge variant={u.settle.open ? "destructive" : "secondary"} className="font-normal">{u.settle.text}</Badge>}</TableCell>
                    <TableCell className="text-sm">{u.prepaymentNew}</TableCell>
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
