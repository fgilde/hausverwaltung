import { getTenantCurrency } from "@/lib/tenant-currency";
import { Download, Building2, DoorOpen, KeyRound, DoorClosed, Coins } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { depositInterest } from "@/lib/deposit";
import { Link } from "@/i18n/navigation";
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

export default async function ReportsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const tenantId = user.tenantId;
  const now = new Date();

  const df = await getDateLocale(locale);
  const [properties, units, charges, deposits] = await Promise.all([
    prisma.property.findMany({
      where: { tenantId },
      include: { buildings: { include: { _count: { select: { units: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.unit.findMany({
      // wie auf der Startseite: nicht selbst vermietete Einheiten zählen nicht (#138, #369)
      where: { tenantId, excludeFromOccupancy: false },
      include: {
        building: { include: { property: true } },
        leases: { select: { startDate: true, endDate: true } },
      },
    }),
    prisma.charge.findMany({ where: { tenantId }, include: { payments: { select: { amount: true } } } }),
    prisma.deposit.findMany({
      where: { tenantId },
      include: {
        account: { select: { name: true } },
        lease: {
          select: {
            id: true,
            unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
            renters: { select: { person: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
    }),
  ]);
  // Kautionsübersicht: offene zuerst, dann nach Objekt/Einheit
  const depositRows = deposits
    .map((d) => {
      const interest = depositInterest(Number(d.amount), d.interestRate ? Number(d.interestRate) : null, d.receivedDate, d.returnedDate);
      return { d, interest, total: Number(d.amount) + interest };
    })
    .sort((a, b) => Number(!!a.d.returnedDate) - Number(!!b.d.returnedDate) ||
      `${a.d.lease.unit.building.property.name} ${a.d.lease.unit.label}`.localeCompare(`${b.d.lease.unit.building.property.name} ${b.d.lease.unit.label}`, "de", { numeric: true }));
  const depositsHeld = depositRows.filter((r) => !r.d.returnedDate).reduce((s, r) => s + r.total, 0);

  const occupied = units.filter((u) =>
    u.leases.some((l) => l.startDate <= now && (!l.endDate || l.endDate >= now)),
  );
  const vacant = units.filter((u) => !occupied.includes(u));
  const totalOpen = charges.reduce((a, c) => {
    const open = Number(c.amount) - c.payments.reduce((s, p) => s + Number(p.amount), 0);
    return a + Math.max(0, open);
  }, 0);

  const kpis = [
    { key: "properties", value: String(properties.length), icon: Building2 },
    { key: "units", value: String(units.length), icon: DoorOpen },
    { key: "occupied", value: String(occupied.length), icon: KeyRound },
    { key: "vacant", value: String(vacant.length), icon: DoorClosed },
    { key: "openItemsValue", value: money(totalOpen, locale, currency), icon: Coins },
  ];

  const unitCount = (p: (typeof properties)[number]) => p.buildings.reduce((a, b) => a + b._count.units, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("reports.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("reports.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" render={<a href="/api/export/properties" />}>
            <Download className="size-4" />
            {t("reports.exportProperties")}
          </Button>
          <Button size="sm" variant="outline" render={<a href="/api/export/openitems" />}>
            <Download className="size-4" />
            {t("reports.exportOpenItems")}
          </Button>
          <Button size="sm" variant="outline" render={<a href="/api/export/tenants" />}>
            <Download className="size-4" />
            {t("reports.exportTenants")}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.key}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {t(`dashboard.${k.key}`)}
              </CardTitle>
              <k.icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{k.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Leerstand */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("reports.vacancy")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {vacant.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("reports.noVacancy")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("units.property")}</TableHead>
                  <TableHead>{t("fields.label")}</TableHead>
                  <TableHead>{t("fields.type")}</TableHead>
                  <TableHead className="text-right">{t("fields.area")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vacant.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="text-muted-foreground">{u.building.property.name}</TableCell>
                    <TableCell className="font-medium">{u.label}</TableCell>
                    <TableCell>{t(`unitType.${u.type}`)}</TableCell>
                    <TableCell className="text-right">{String(u.area)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Objektbestand */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("reports.portfolio")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("fields.name")}</TableHead>
                <TableHead>{t("fields.management")}</TableHead>
                <TableHead>{t("dashboard.location")}</TableHead>
                <TableHead className="text-right">{t("dashboard.unitsCount")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {properties.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell>{t(`managementType.${p.management}`)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {p.zip} {p.city}
                  </TableCell>
                  <TableCell className="text-right">{unitCount(p)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Kautionen */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("reports.deposits")}</CardTitle>
          {depositRows.length > 0 && (
            <span className="text-sm text-muted-foreground">
              {t("reports.depositsTotal")} ({t("reports.depositsOpen")}): <span className="font-medium text-foreground">{money(depositsHeld, locale, currency)}</span>
            </span>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {depositRows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("reports.depositsEmpty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("units.property")}</TableHead>
                  <TableHead>{t("renter.title")}</TableHead>
                  <TableHead>{t("fields.type")}</TableHead>
                  <TableHead>{t("deposit.account")}</TableHead>
                  <TableHead>{t("deposit.receivedDate")}</TableHead>
                  <TableHead className="text-right">{t("fields.amount")}</TableHead>
                  <TableHead className="text-right">{t("deposit.interest")}</TableHead>
                  <TableHead>{t("units.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {depositRows.map(({ d, interest }) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">
                      <Link href={`/leases/${d.lease.id}`} className="hover:underline">
                        {d.lease.unit.building.property.name} · {d.lease.unit.label}
                      </Link>
                    </TableCell>
                    <TableCell>{d.lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ")}</TableCell>
                    <TableCell>{t(`depositType.${d.type}`)}</TableCell>
                    <TableCell className="text-muted-foreground">{d.account?.name ?? "–"}</TableCell>
                    <TableCell>{d.receivedDate ? date(d.receivedDate, df) : "–"}</TableCell>
                    <TableCell className="text-right">{money(Number(d.amount), locale, currency)}</TableCell>
                    <TableCell className="text-right">{interest > 0 ? money(interest, locale, currency) : "–"}</TableCell>
                    <TableCell>
                      {d.returnedDate ? `${t("reports.depositsReturned")} ${date(d.returnedDate, df)}` : t("reports.depositsOpen")}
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
