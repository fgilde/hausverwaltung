import { getTenantCurrency } from "@/lib/tenant-currency";
import { getDateLocale } from "@/lib/date-locale";
import { getTranslations, getLocale } from "next-intl/server";
import { Printer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { arrears } from "@/lib/dunning";
import { date, money } from "@/lib/format";
import { configuredProviders } from "@/server/letters";
import { DunningDialog } from "@/components/dunning-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";

// Wer schuldet wie viel seit wann: eine Zeile je Mietvertrag mit allem Überfälligen, Mahnen in einem Schreiben.
export default async function DunningPage({
  searchParams,
}: {
  searchParams: Promise<{ minDays?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const minDays = Math.max(0, Number(sp.minDays) || 0);
  const now = new Date();

  const [charges, providers, propertyCount] = await Promise.all([
    prisma.charge.findMany({
      where: { tenantId: user.tenantId, dueDate: { lt: now } },
      include: {
        payments: { select: { amount: true } },
        dunnings: { select: { level: true, date: true, fee: true } },
        lease: { include: { unit: { include: { building: { include: { property: true } } } }, renters: { include: { person: true } } } },
      },
    }),
    canWrite ? configuredProviders(user.tenantId) : [],
    prisma.property.count({ where: { tenantId: user.tenantId } }),
  ]);

  const groups = new Map<string, typeof charges>();
  for (const c of charges) {
    const key = c.leaseId ?? c.areaAllocationId ?? "";
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const rows = [...groups].flatMap(([key, list]) => {
    const due = arrears(list.map((c) => ({
      id: c.id, dueDate: c.dueDate, amount: Number(c.amount), paid: c.payments.reduce((a, p) => a + Number(p.amount), 0),
      dunnings: c.dunnings.map((d) => ({ ...d, fee: Number(d.fee) })),
    })), now);
    if (!due || due.days < minDays) return [];
    const lease = list[0].lease;
    const names = lease?.renters.map((r) => [r.person.firstName, r.person.lastName].filter(Boolean).join(" ")).join(", ") ?? "";
    return [{ key, lease, names, unit: lease?.unit.label ?? list[0].description ?? t("common.none"), property: lease?.unit.building.property, due }];
  });
  const manyProperties = propertyCount > 1;
  const cols = manyProperties ? 7 : 6;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("dunning.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("dunning.subtitle")}</p>
      </div>

      <form className="flex items-end gap-3">
        <div className="space-y-1">
          <label htmlFor="minDays" className="text-xs text-muted-foreground">{t("dunning.minDays")}</label>
          <input
            id="minDays"
            name="minDays"
            type="number"
            min={0}
            defaultValue={minDays}
            className="flex h-9 w-32 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30"
          />
        </div>
        <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
      </form>

      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("dunning.empty")}</p>
          ) : (
            <DataTable csvName={t("dunning.title")} defaultSort="debt:desc">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead col="tenant">{t("dunning.tenant")}</SortHead>
                    {manyProperties && <SortHead col="property">{t("dunning.property")}</SortHead>}
                    <SortHead col="since">{t("dunning.since")}</SortHead>
                    <SortHead col="items" firstDir="desc" className="text-right">{t("dunning.items")}</SortHead>
                    <SortHead col="level" firstDir="desc">{t("dunning.level")}</SortHead>
                    <SortHead col="debt" firstDir="desc" className="text-right">{t("dunning.debt")}</SortHead>
                    <SortHead csv={false} className="w-24 text-right">{t("common.actions")}</SortHead>
                  </TableRow>
                </TableHeader>
                <DataBody colSpan={cols} totals={{ label: t("table.sum"), lead: cols - 2, cols: ["debt"], locale, currency }}>
                  {rows.map(({ key, lease, names, unit, property, due }) => (
                    <DataRow
                      key={key || "none"}
                      sort={{ tenant: `${unit} ${names}`, property: property?.name ?? null, since: due.since.getTime(), items: due.items.length, level: due.level, debt: due.sum }}
                      search={`${unit} ${names} ${property?.name ?? ""}`}
                    >
                      <TableCell className="whitespace-normal">
                        {lease ? (
                          <Link href={`/finances?status=UNPAID&lease=${lease.id}`} className="font-medium hover:underline" data-testid={`dun-${lease.id}`}>{unit}</Link>
                        ) : (
                          <span className="font-medium">{unit}</span>
                        )}
                        {names && <span className="text-muted-foreground"> · {names}</span>}
                        {lease?.endDate && lease.endDate < now && <span className="text-xs text-muted-foreground"> · {t("leases.ended")}</span>}
                      </TableCell>
                      {manyProperties && <TableCell className="text-muted-foreground">{property?.name}</TableCell>}
                      <TableCell>
                        {date(due.since, df)} <span className="text-muted-foreground">({t("dunning.days", { count: due.days })})</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{due.items.length}</TableCell>
                      <TableCell>
                        {due.last && (
                          <span className="inline-flex items-center gap-2">
                            <Badge variant="outline">M{due.level}</Badge>
                            <span className="text-muted-foreground">{date(due.last, df)}</span>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{money(due.sum, locale, currency)}</TableCell>
                      <TableCell>
                        {canWrite && lease && (
                          <div className="flex items-center justify-end gap-1">
                            {due.level > 0 && (
                              <Button variant="ghost" size="icon" aria-label={t("print.printPdf")} title={t("print.printPdf")} render={<a href={`/api/dunning/${lease.id}/pdf?by=lease`} target="_blank" rel="noopener noreferrer" />}>
                                <Printer className="size-4" />
                              </Button>
                            )}
                            {due.level < 3 && <DunningDialog leaseId={lease.id} renterName={names} hasEmail={!!lease.renters[0]?.person.email} providers={providers} />}
                          </div>
                        )}
                      </TableCell>
                    </DataRow>
                  ))}
                </DataBody>
              </Table>
            </DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
