import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { recurringComponentAmountAt } from "@/lib/rent-components";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Download } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LeaseDialog } from "@/components/lease-dialogs";
import { DeleteButton } from "@/components/delete-button";
import { deleteLease } from "@/server/actions/leases";

// Filter wie bei Personen: Aktiv zuerst und vorausgewählt, "Alle" am Ende. Aktiv = nicht beendet,
// also auch künftige Verträge, damit ein unterschriebener Vertrag bis zum Einzug nicht verschwindet.
const LEASE_FILTERS = ["active", "ended", "all"] as const;

export default async function LeasesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const filter = LEASE_FILTERS.find((f) => f === sp.status) ?? "active";
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);

  const [leases, units, persons, customDefs] = await Promise.all([
    prisma.lease.findMany({
      where: { tenantId: user.tenantId },
      include: {
        unit: { include: { building: { include: { property: true } } } },
        renters: { include: { person: true } },
        components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } },
      },
      orderBy: { startDate: "desc" },
    }),
    prisma.unit.findMany({
      where: { tenantId: user.tenantId },
      include: { building: { include: { property: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.person.findMany({
      where: { tenantId: user.tenantId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "LEASE" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
  ]);

  const unitOpts = units.map((u) => ({
    value: u.id,
    label: `${u.building.property.name} · ${u.building.name} · ${u.label}`,
  }));
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}, ${p.firstName}` }));

  const now = new Date();
  const statusOf = (l: (typeof leases)[number]) => {
    if (l.startDate > now) return { key: "future", variant: "outline" as const };
    if (l.endDate && l.endDate < now) return { key: "ended", variant: "outline" as const };
    return { key: "active", variant: "secondary" as const };
  };
  const shown = leases.filter((l) => filter === "all" || (statusOf(l).key === "ended") === (filter === "ended"));
  const warm = (l: (typeof leases)[number]) =>
    Number(l.rentCold) + recurringComponentAmountAt(l.components, now);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("leases.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("leases.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" render={<a href="/api/export/tenants" />}>
            <Download className="size-4" />
            {t("common.exportCsv")}
          </Button>
          <LeaseDialog units={unitOpts} persons={personOpts} customDefs={customDefs} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {LEASE_FILTERS.map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? "secondary" : "ghost"}
            aria-current={filter === f ? "true" : undefined}
            render={<Link href={{ pathname: "/leases", query: { status: f } }} />}
          >
            {f === "all" ? t("common.all") : t(`leases.${f}`)}
          </Button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {shown.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("leases.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("leases.unit")}</TableHead>
                  <TableHead>{t("leases.tenant")}</TableHead>
                  <TableHead className="text-right">{t("leases.coldRent")}</TableHead>
                  <TableHead className="text-right">{t("leases.warmRent")}</TableHead>
                  <TableHead>{t("leases.start")}</TableHead>
                  <TableHead>{t("leases.status")}</TableHead>
                  <TableHead className="w-24 text-right">{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((l) => {
                  const st = statusOf(l);
                  return (
                    <TableRow key={l.id} className={st.key === "ended" ? "text-muted-foreground" : undefined}>
                      <TableCell className="font-medium">
                        <Link href={`/leases/${l.id}`} className="hover:underline">
                          {l.unit.building.property.name} · {l.unit.label}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`).join(", ") ||
                          t("common.none")}
                      </TableCell>
                      <TableCell className="text-right">{money(Number(l.rentCold), locale, currency)}</TableCell>
                      <TableCell className="text-right">{money(warm(l), locale, currency)}</TableCell>
                      <TableCell>{date(l.startDate, df)}</TableCell>
                      <TableCell>
                        <Badge variant={st.variant}>{t(`leases.${st.key}`)}</Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <LeaseDialog
                            units={unitOpts}
                            customDefs={customDefs}
                            lease={{
                              id: l.id,
                              unitId: l.unitId,
                              startDate: l.startDate,
                              endDate: l.endDate,
                              rentCold: String(l.rentCold),
                              personCount: l.personCount,
                              noticePeriodM: l.noticePeriodM,
                              paymentReference: l.paymentReference,
                              custom: (l.custom as Record<string, string>) ?? {},
                            }}
                          />
                          <DeleteButton action={deleteLease} id={l.id} />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
