import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { componentPartsAt, recurringComponentAmountAt, rentColdAt } from "@/lib/rent-components";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Download } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { LeaseDialog } from "@/components/lease-dialogs";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { unitSortKey } from "@/lib/data-table";
import { extraColumns, customColumns } from "@/components/extra-columns";
import { DeleteButton } from "@/components/delete-button";
import { deleteLease } from "@/server/actions/leases";

export default async function LeasesPage() {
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
        adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
        occupancies: { where: { validFrom: { lte: new Date() } }, orderBy: { validFrom: "desc" }, take: 1, select: { persons: true } },
        deposit: { select: { amount: true } },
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
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));

  const now = new Date();
  const statusOf = (l: (typeof leases)[number]) => {
    if (l.startDate > now) return { key: "future", variant: "outline" as const };
    if (l.endDate && l.endDate < now) return { key: "ended", variant: "outline" as const };
    return { key: "active", variant: "secondary" as const };
  };
  const cold = (l: (typeof leases)[number]) => rentColdAt(l.rentCold, l.adjustments, now);
  const extra = (l: (typeof leases)[number]) => recurringComponentAmountAt(l.components, now);
  const warm = (l: (typeof leases)[number]) => cold(l) + extra(l);
  // Zusatzspalten, über die Spaltenauswahl einblendbar
  const fmt = { locale, currency, df };
  type Row = (typeof leases)[number];
  const parts = extraColumns<Row>((["nk", "hk", "parking", "other"] as const).map((k) => ({
    col: k, label: t(`extraColumns.${k}`), kind: "money", value: (l) => componentPartsAt(l.components, now)[k],
  })), fmt);
  const more = extraColumns<Row>([
    { col: "building", label: t("units.building"), kind: "text", value: (l) => l.unit.building.name },
    { col: "area", label: t("fields.area"), kind: "number", value: (l) => Number(l.unit.area) },
    { col: "rooms", label: t("fields.rooms"), kind: "number", value: (l) => (l.unit.rooms ? Number(l.unit.rooms) : null) },
    { col: "sqm", label: t("units.rentPerSqm"), kind: "money", value: (l) => (Number(l.unit.area) > 0 ? cold(l) / Number(l.unit.area) : null) },
    { col: "persons", label: t("leases.personCount"), kind: "number", value: (l) => l.occupancies[0]?.persons ?? l.personCount },
    { col: "notice", label: t("leases.noticePeriod"), kind: "number", value: (l) => l.noticePeriodM },
    { col: "reference", label: t("leases.paymentReference"), kind: "text", value: (l) => l.paymentReference },
    { col: "deposit", label: t("extraColumns.deposit"), kind: "money", value: (l) => (l.deposit ? Number(l.deposit.amount) : null) },
    ...customColumns<Row>(customDefs),
  ], fmt);
  const in90 = new Date(now.getTime() + 90 * 86_400_000);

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

      <Card>
        <CardContent className="p-0">
          {leases.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("leases.empty")}</p>
          ) : (
            <DataTable name="leases" off={[...parts.off, ...more.off]}
              csvName={t("leases.title")}
              defaultSort="start:desc"
              filters={[
                {
                  col: "status",
                  label: t("leases.status"),
                  options: ["active", "future", "ended"].map((k) => ({ value: k, label: t(`leases.${k}`) })),
                  defaultValue: "active", // standardmäßig nur laufende Verträge
                },
                { col: "ends", label: t("leases.end"), options: [{ value: "90", label: t("leases.endsSoon") }] },
                {
                  col: "property",
                  label: t("units.property"),
                  options: [...new Map(leases.map((l) => [l.unit.building.property.id, l.unit.building.property.name]))]
                    .map(([value, label]) => ({ value, label }))
                    .sort((a, b) => a.label.localeCompare(b.label, "de")),
                },
              ]}
            >
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead fixed col="unit">{t("leases.unit")}</SortHead>
                  <SortHead col="tenant">{t("leases.tenant")}</SortHead>
                  <SortHead col="cold" firstDir="desc" className="text-right">{t("leases.coldRent")}</SortHead>
                  <SortHead col="extra" firstDir="desc" className="text-right">{t("leases.extras")}</SortHead>
                  {parts.heads}
                  <SortHead col="warm" firstDir="desc" className="text-right">{t("leases.warmRent")}</SortHead>
                  <SortHead col="start" firstDir="desc">{t("leases.start")}</SortHead>
                  <SortHead col="end" firstDir="desc">{t("leases.end")}</SortHead>
                  <SortHead col="status">{t("leases.status")}</SortHead>
                  {more.heads}
                  <SortHead className="w-24 text-right" csv={false}>{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody
                colSpan={9 + parts.off.length + more.off.length}
                totals={{
                  label: t("table.sum"),
                  cols: ["tenant", "cold", "extra", ...parts.off, "warm", "start", "end", "status", ...more.off],
                  sum: ["cold", "extra", ...parts.off, "warm", "deposit"],
                  locale, currency,
                }}
              >
                {leases.map((l) => {
                  const st = statusOf(l);
                  const unitLabel = `${l.unit.building.property.name} · ${l.unit.label}`;
                  const tenants = l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ");
                  return (
                    <DataRow
                      key={l.id}
                      sort={{
                        unit: unitSortKey(l.unit.building.property.name, l.unit.label),
                        tenant: l.renters.map((r) => `${r.person.lastName} ${r.person.firstName}`).join(", "),
                        cold: cold(l),
                        extra: extra(l),
                        warm: warm(l),
                        start: l.startDate.getTime(),
                        end: l.endDate ? l.endDate.getTime() : null,
                        status: ["active", "future", "ended"].indexOf(st.key),
                        ...parts.sort(l),
                        ...more.sort(l),
                      }}
                      search={`${unitLabel} ${tenants} ${l.paymentReference ?? ""}`}
                      filter={{ status: st.key, property: l.unit.building.property.id, ends: l.endDate && l.endDate >= now && l.endDate <= in90 ? "90" : "" }}
                    >
                      <TableCell className="font-medium">
                        <Link href={`/leases/${l.id}`} className="hover:underline">
                          {unitLabel}
                        </Link>
                      </TableCell>
                      <TableCell col="tenant" className="text-muted-foreground">
                        {tenants || t("common.none")}
                      </TableCell>
                      <TableCell col="cold" className="text-right">{money(cold(l), locale, currency)}</TableCell>
                      <TableCell col="extra" className="text-right">{money(extra(l), locale, currency)}</TableCell>
                      {parts.cells(l)}
                      <TableCell col="warm" className="text-right">{money(warm(l), locale, currency)}</TableCell>
                      <TableCell col="start">{date(l.startDate, df)}</TableCell>
                      <TableCell col="end" className={l.endDate ? "" : "text-muted-foreground"}>{l.endDate ? date(l.endDate, df) : t("leases.unlimited")}</TableCell>
                      <TableCell col="status">
                        <Badge variant={st.variant}>{t(`leases.${st.key}`)}</Badge>
                      </TableCell>
                      {more.cells(l)}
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
                    </DataRow>
                  );
                })}
              </DataBody>
            </Table>
            </DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
