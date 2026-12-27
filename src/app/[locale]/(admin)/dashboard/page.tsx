import { cookies } from "next/headers";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { recurringComponentAmountAt, rentColdAt } from "@/lib/rent-components";
import {
  Building2,
  DoorOpen,
  KeyRound,
  DoorClosed,
  Banknote,
  Coins,
  Wrench,
  CalendarClock,
  Plus,
  Lightbulb,
  X,
  Check,
  ChevronRight,
  ArrowLeftRight,
  Inbox,
  FileClock,
  Settings2,
} from "lucide-react";
import { SECTION_TILES, STAT_TILES, isStatTile, normalizeTiles, type TileKey } from "@/lib/dashboard-tiles";
import { noticeDeadline } from "@/lib/contracts";
import { reviewWhere } from "@/server/payment-review";
import { TilePicker } from "@/components/dashboard-tiles";
import { saveDashboardTiles } from "@/server/actions/dashboard";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, date, intlLocale } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField } from "@/components/form-fields";
import { createTask, toggleTask, deleteTask } from "@/server/actions/tasks";
import { AiAssistant } from "@/components/ai-assistant";
import { OccupancyDonut } from "@/components/dashboard-charts";
import { MonthlyChart } from "@/components/monthly-chart";
import { ReminderButton } from "@/components/reminder-button";

export default async function DashboardPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;
  const now = new Date();

  const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1));
  const in90 = new Date(now.getTime() + 90 * 864e5);
  const in30 = new Date(now.getTime() + 30 * 864e5);

  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [me, monthPayments, toReview, autoCount, contracts] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { dashboardTiles: true } }),
    prisma.payment.findMany({ where: { tenantId, splitFromId: null, date: { gte: monthStart } }, select: { amount: true, direction: true, reviewedAt: true, autoAssigned: true, expectedAmount: true } }),
    prisma.payment.count({ where: reviewWhere(tenantId, "open") }),
    prisma.payment.count({ where: reviewWhere(tenantId, "auto") }),
    prisma.contract.findMany({ where: { tenantId, active: true, endDate: { gte: now } }, select: { endDate: true, noticeMonths: true } }),
  ]);
  const tiles = normalizeTiles(me?.dashboardTiles ?? null);

  const [properties, units, leases, charges, openTickets, maintenance, tasks, paymentsRecent, expiringLeases, upcomingMaint] = await Promise.all([
    prisma.property.findMany({
      where: { tenantId },
      include: { buildings: { include: { _count: { select: { units: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.unit.findMany({
      // nicht selbst vermietete Einheiten zählen nicht in Belegung/Leerstand (#138)
      where: { tenantId, excludeFromOccupancy: false },
      select: { id: true, leases: { select: { startDate: true, endDate: true } } },
    }),
    prisma.lease.findMany({
      where: { tenantId, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
      include: {
        components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } },
        adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
      },
    }),
    prisma.charge.findMany({ where: { tenantId }, include: { payments: { select: { amount: true, direction: true } } } }),
    prisma.ticket.count({ where: { tenantId, status: { not: "ERLEDIGT" } } }),
    prisma.maintenanceContract.findMany({ where: { tenantId, nextDue: { lt: now } }, select: { id: true } }),
    prisma.task.findMany({ where: { tenantId, done: false }, orderBy: [{ dueDate: "asc" }], take: 8 }),
    // nur Sollstellungen zugeordnete Eingänge (#137): Umbuchungen, Darlehen usw. verzerren sonst Soll/Ist
    prisma.payment.findMany({ where: { tenantId, direction: "EINGANG", chargeId: { not: null }, date: { gte: sixMonthsAgo } }, select: { date: true, amount: true } }),
    prisma.lease.findMany({ where: { tenantId, endDate: { gte: now, lte: in90 } }, select: { id: true } }),
    prisma.maintenanceContract.count({ where: { tenantId, nextDue: { gte: now, lte: in30 } } }),
  ]);

  const isOccupied = (ls: { startDate: Date; endDate: Date | null }[]) =>
    ls.some((l) => l.startDate <= now && (!l.endDate || l.endDate >= now));
  const totalUnits = units.length;
  const occupied = units.filter((u) => isOccupied(u.leases)).length;
  const vacant = totalUnits - occupied;
  const rate = totalUnits ? Math.round((occupied / totalUnits) * 100) : 0;

  const monthlyRent = leases.reduce(
    (a, l) => a + rentColdAt(l.rentCold, l.adjustments, now) + recurringComponentAmountAt(l.components, now),
    0,
  );
  let totalOpen = 0;
  let overdueCount = 0;
  for (const c of charges) {
    const open = Number(c.amount) - c.payments.reduce((a, p) => a + Number(p.amount), 0);
    if (open > 0.001) {
      totalOpen += open;
      if (c.dueDate < now) overdueCount++;
    }
  }
  const dueMaintenance = maintenance.length;

  const unitCount = (p: (typeof properties)[number]) => p.buildings.reduce((a, b) => a + b._count.units, 0);

  // verbuchte Umsätze im laufenden Monat: geprüft oder automatisch ohne Abweichung übernommen
  const booked = monthPayments.filter((p) => p.reviewedAt || (p.autoAssigned && p.expectedAmount == null));
  const sumDir = (dir: string) => booked.filter((p) => p.direction === dir).reduce((a, p) => a + Number(p.amount), 0);
  const in90d = new Date(now.getTime() + 90 * 864e5);
  const noticeSoon = contracts.filter((c) => {
    const d = noticeDeadline(c.endDate, c.noticeMonths);
    return d && d >= now && d <= in90d;
  }).length;

  type Stat = { value: string; icon: typeof Building2; sub?: string; href?: string };
  const stats: Record<(typeof STAT_TILES)[number], Stat> = {
    properties: { value: String(properties.length), icon: Building2, href: "/properties" },
    units: { value: String(totalUnits), icon: DoorOpen, href: "/units" },
    occupied: { value: String(occupied), icon: KeyRound, sub: `${t("dashboard.occupancyRate")}: ${rate}%`, href: "/units?f.status=occupied" },
    vacant: { value: String(vacant), icon: DoorClosed, href: "/leasing" },
    monthlyRent: { value: money(monthlyRent, locale, currency), icon: Banknote, href: "/leases?sort=unit:asc" },
    openItemsValue: { value: money(totalOpen, locale, currency), icon: Coins, href: "/finances" },
    bookedTx: {
      value: money(sumDir("EINGANG") - sumDir("AUSGANG"), locale, currency),
      icon: ArrowLeftRight,
      sub: t("dashboard.bookedSub", { inc: money(sumDir("EINGANG"), locale, currency), out: money(sumDir("AUSGANG"), locale, currency) }),
      href: `/finances?tab=payments&from=${monthStart.toISOString().slice(0, 10)}`,
    },
    toReview: { value: String(toReview), icon: Inbox, sub: [t("dashboard.monthSub", { month: new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(monthStart), booked: booked.length, total: monthPayments.length }), autoCount ? t("dashboard.autoSub", { count: autoCount }) : ""].filter(Boolean).join(" · "), href: "/finances/review" },
    openTickets: { value: String(openTickets), icon: Wrench, href: "/tickets" },
    dueMaintenance: { value: String(dueMaintenance), icon: CalendarClock, href: "/tickets" },
    contractsNotice: { value: String(noticeSoon), icon: FileClock, href: "/contracts" },
  };
  const tileLabels = Object.fromEntries(
    [...STAT_TILES, ...SECTION_TILES].map((k) => [k, t(`dashboard.tile.${k}`)]),
  ) as Record<TileKey, string>;

  const insights: { text: string; href: string }[] = [];
  if (toReview > 0) insights.push({ text: t("dashboard.insightReview", { count: toReview }), href: "/finances/review" });
  if (autoCount > 0) insights.push({ text: t("dashboard.insightAuto", { count: autoCount }), href: "/finances/review?view=auto" });
  if (noticeSoon > 0) insights.push({ text: t("dashboard.insightNotice", { count: noticeSoon }), href: "/contracts" });
  if (overdueCount > 0) insights.push({ text: t("dashboard.insightOverdue", { count: overdueCount }), href: "/finances?status=OVERDUE" });
  if (expiringLeases.length > 0) insights.push({ text: t("dashboard.insightExpiring", { count: expiringLeases.length }), href: "/leases?f.status=*&f.ends=90&sort=end:asc" });
  if (openTickets > 0) insights.push({ text: t("dashboard.insightTickets", { count: openTickets }), href: "/tickets" });
  if (dueMaintenance > 0) insights.push({ text: t("dashboard.insightMaintenance", { count: dueMaintenance }), href: "/tickets" });
  if (upcomingMaint > 0) insights.push({ text: t("dashboard.insightUpcomingMaint", { count: upcomingMaint }), href: "/calendar" });

  // 6-Monats-Verlauf: Sollstellung vs. Zahlungseingang
  const months = Array.from({ length: 6 }, (_, k) => {
    const i = 5 - k;
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const due = charges.filter((c) => { const p = new Date(c.period); return p.getUTCFullYear() === y && p.getUTCMonth() === m; });
    const soll = due.reduce((a, c) => a + Number(c.amount), 0);
    // Zahlungen für diesen Monat, egal wann sie kamen (Miete oft schon am Vormonatsletzten)
    const assigned = due.reduce((a, c) => a + c.payments.filter((p) => p.direction === "EINGANG").reduce((s, p) => s + Number(p.amount), 0), 0);
    const booked = paymentsRecent
      .filter((p) => { const x = new Date(p.date); return x.getUTCFullYear() === y && x.getUTCMonth() === m; })
      .reduce((a, p) => a + Number(p.amount), 0);
    const label = new Intl.DateTimeFormat(intlLocale(locale), { month: "short" }).format(d);
    const iso = (x: Date) => x.toISOString().slice(0, 10);
    const list = "/finances?tab=payments&dir=EINGANG";
    const bookedHref = `${list}&from=${iso(d)}&to=${iso(new Date(Date.UTC(y, m + 1, 0)))}`;
    return {
      assigned: { label, soll, zahlung: assigned, href: `${list}&month=${iso(d).slice(0, 7)}` },
      booked: { label, soll, zahlung: booked, href: bookedHref },
    };
  });
  const monthly = { assigned: months.map((x) => x.assigned), booked: months.map((x) => x.booked) };
  const monthMode = (await cookies()).get("dashMonthMode")?.value === "booked" ? "booked" : "assigned";

  const statCard = (k: (typeof STAT_TILES)[number]) => {
    const st = stats[k];
    const body = (
      <Card key={k} className={st.href ? "h-full transition-colors hover:bg-muted/40" : "h-full"} data-testid={`dash-${k}`}>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">{tileLabels[k]}</CardTitle>
          <st.icon className="size-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold tabular-nums">{st.value}</div>
          {st.sub ? <p className="text-xs text-muted-foreground">{st.sub}</p> : null}
        </CardContent>
      </Card>
    );
    return st.href ? (
      <Link key={k} href={st.href} className="block">
        {body}
      </Link>
    ) : (
      body
    );
  };

  const section = (k: (typeof SECTION_TILES)[number]) => {
    if (k === "charts")
      return (
        <div key={k} className="grid gap-6 lg:grid-cols-3" data-testid="dash-charts">
          <Card className="lg:col-span-2">
            <MonthlyChart data={monthly} initial={monthMode} locale={locale} currency={currency} />
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.chartOccupancy")}</CardTitle>
            </CardHeader>
            <CardContent>
              <OccupancyDonut occupied={occupied} vacant={vacant} rate={rate} labels={{ occupied: t("dashboard.occupied"), vacant: t("dashboard.vacant") }} />
            </CardContent>
          </Card>
        </div>
      );
    if (k === "tasks")
      return (
        <Card key={k} data-testid="dash-tasks">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("dashboard.tasks")}</CardTitle>
            <div className="flex items-center gap-2">
              <ReminderButton />
              <CrudDialog
                trigger={
                  <Button size="sm">
                    <Plus className="size-4" />
                    {t("dashboard.addTask")}
                  </Button>
                }
                title={t("dashboard.addTask")}
                action={createTask}
                submitLabel={t("common.create")}
              >
                <TextField name="title" label={t("fields.name")} />
                <TextField name="dueDate" label={t("tickets.nextDue")} type="date" required={false} />
              </CrudDialog>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {tasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("dashboard.noTasks")}</p>
            ) : (
              tasks.map((task) => (
                <div key={task.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                  <div>
                    <span>{task.title}</span>
                    {task.dueDate ? (
                      <span className={`ml-2 text-xs ${task.dueDate < now ? "text-destructive" : "text-muted-foreground"}`}>{date(task.dueDate, df)}</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <form action={toggleTask}>
                      <input type="hidden" name="id" value={task.id} />
                      <Button type="submit" variant="ghost" size="icon" aria-label={t("common.save")}>
                        <Check className="size-4" />
                      </Button>
                    </form>
                    <form action={deleteTask}>
                      <input type="hidden" name="id" value={task.id} />
                      <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                        <X className="size-4" />
                      </Button>
                    </form>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      );
    if (k === "assistant") return <AiAssistant key={k} />;
    return (
      <Card key={k} data-testid="dash-propertyList">
        <CardHeader>
          <CardTitle>{t("dashboard.recentProperties")}</CardTitle>
          <CardDescription>{properties.length} · HaVeWa</CardDescription>
        </CardHeader>
        <CardContent>
          {properties.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("dashboard.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("dashboard.recentProperties")}</TableHead>
                  <TableHead>{t("dashboard.type")}</TableHead>
                  <TableHead>{t("dashboard.management")}</TableHead>
                  <TableHead>{t("dashboard.location")}</TableHead>
                  <TableHead className="text-right">{t("dashboard.unitsCount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {properties.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <Link href={`/properties/${p.id}`} className="hover:underline">{p.name}</Link>
                    </TableCell>
                    <TableCell>{t(`propertyType.${p.type}`)}</TableCell>
                    <TableCell>
                      <Badge variant={p.management === "WEG" ? "secondary" : "outline"}>{t(`managementType.${p.management}`)}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.zip} {p.city}
                    </TableCell>
                    <TableCell className="text-right">{unitCount(p)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    );
  };

  // aufeinanderfolgende Kennzahlen bilden ein Raster, Bereiche stehen in voller Breite
  const blocks: (TileKey[] | TileKey)[] = [];
  for (const k of tiles) {
    const last = blocks.at(-1);
    if (isStatTile(k) && Array.isArray(last)) last.push(k);
    else blocks.push(isStatTile(k) ? [k] : k);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("dashboard.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("dashboard.subtitle")}</p>
        </div>
        <CrudDialog
          trigger={
            <Button variant="outline" size="sm" data-testid="dash-customize">
              <Settings2 className="size-4" />
              {t("dashboard.customize")}
            </Button>
          }
          title={t("dashboard.customize")}
          action={saveDashboardTiles}
          submitLabel={t("common.save")}
          extraActions={
            <Button type="submit" name="intent" value="reset" variant="outline" data-testid="dash-reset">
              {t("dashboard.resetTiles")}
            </Button>
          }
        >
          <TilePicker all={[...STAT_TILES, ...SECTION_TILES]} selected={tiles} labels={tileLabels} />
        </CrudDialog>
      </div>

      {/* Hinweise oben: was jetzt zu tun ist */}
      {insights.length > 0 ? (
        <div className="flex flex-wrap gap-2" data-testid="dash-insights">
          <Lightbulb className="mt-1.5 size-4 text-muted-foreground" aria-label={t("dashboard.insights")} />
          {insights.map((i, idx) => (
            <Link
              key={idx}
              href={i.href}
              className="flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-sm transition-colors hover:bg-primary/10"
            >
              {i.text}
              <ChevronRight className="size-3.5 text-muted-foreground" />
            </Link>
          ))}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="dash-insights">
          <Lightbulb className="size-4" />
          {t("dashboard.allGood")}
        </p>
      )}

      {blocks.map((b) =>
        Array.isArray(b) ? (
          <div key={b.join()} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {b.map((k) => statCard(k as (typeof STAT_TILES)[number]))}
          </div>
        ) : (
          section(b as (typeof SECTION_TILES)[number])
        ),
      )}
    </div>
  );
}
