import { getTranslations, getLocale } from "next-intl/server";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { currentPhase, lostRent, vacancyDays } from "@/lib/tenant-change";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ColumnTable } from "@/components/table-columns";
import { StartChangeDialog } from "@/components/tenant-change";

const fullName = (p: { firstName: string; lastName: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(" ");

/** Laufende und abgeschlossene Mieterwechsel (Issue 06) mit Phase, offenen Punkten, Leerstand und entgangener Miete. */
export default async function TenantChangesPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const now = new Date();

  const [changes, leases] = await Promise.all([
    prisma.tenantChange.findMany({
      where: { tenantId: user.tenantId },
      include: {
        unit: {
          select: {
            label: true,
            building: { select: { property: { select: { name: true } } } },
          },
        },
        oldLease: {
          select: {
            rentCold: true,
            renters: {
              select: {
                person: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
        newLease: {
          select: {
            renters: {
              select: {
                person: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
        tasks: { select: { phase: true, done: true, dueDate: true } },
      },
      orderBy: [
        { closedAt: { sort: "desc", nulls: "first" } },
        { moveOut: "asc" },
      ],
    }),
    prisma.lease.findMany({
      where: {
        tenantId: user.tenantId,
        startDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gte: now } }],
      },
      select: {
        id: true,
        unit: {
          select: {
            label: true,
            building: { select: { property: { select: { name: true } } } },
          },
        },
        renters: {
          select: { person: { select: { firstName: true, lastName: true } } },
        },
      },
    }),
  ]);
  const leaseOpts = leases
    .map((l) => ({
      value: l.id,
      label: `${l.unit.building.property.name} · ${l.unit.label} · ${l.renters.map((r) => fullName(r.person)).join(", ")}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("tenantChange.title")}
          </h1>
        </div>
        {roleAllows(user.role, WRITE_ROLES) && (
          <StartChangeDialog leases={leaseOpts} />
        )}
      </div>
      <Card>
        <CardContent className="p-0">
          {changes.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {t("tenantChange.empty")}
            </p>
          ) : (
            <ColumnTable name="tenantChanges">
<Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("tenantChange.unit")}</TableHead>
                  <TableHead col="old">{t("tenantChange.oldTenant")}</TableHead>
                  <TableHead col="moveOut">{t("tenantChange.moveOut")}</TableHead>
                  <TableHead col="new">{t("tenantChange.newTenant")}</TableHead>
                  <TableHead col="phase">{t("tenantChange.phase")}</TableHead>
                  <TableHead col="open" className="text-right">
                    {t("tenantChange.openItems")}
                  </TableHead>
                  <TableHead col="vacancy" className="text-right">
                    {t("tenantChange.vacancy")}
                  </TableHead>
                  <TableHead col="lost" className="text-right">
                    {t("tenantChange.lostRent")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {changes.map((c) => {
                  const open = c.tasks.filter((x) => !x.done);
                  const overdue = open.filter(
                    (x) => x.dueDate && x.dueDate < now,
                  ).length;
                  const phase = c.closedAt ? null : currentPhase(c.tasks);
                  const days =
                    c.moveOut && c.moveOut < now
                      ? vacancyDays(c.moveOut, c.moveIn, now)
                      : 0;
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Link
                          href={`/tenant-changes/${c.id}`}
                          className="font-medium hover:underline"
                        >
                          {c.unit.building.property.name} · {c.unit.label}
                        </Link>
                      </TableCell>
                      <TableCell col="old">
                        {c.oldLease?.renters
                          .map((r) => fullName(r.person))
                          .join(", ") ?? "–"}
                      </TableCell>
                      <TableCell col="moveOut">
                        {c.moveOut ? date(c.moveOut, df) : "–"}
                      </TableCell>
                      <TableCell col="new">
                        {c.newLease?.renters
                          .map((r) => fullName(r.person))
                          .join(", ") ?? (
                          <span className="text-muted-foreground">
                            {t("tenantChange.searching")}
                          </span>
                        )}
                      </TableCell>
                      <TableCell col="phase">
                        {c.closedAt ? (
                          <Badge variant="outline">
                            {t("tenantChange.closed")}
                          </Badge>
                        ) : phase ? (
                          <Badge variant="secondary">
                            {t(`tenantChange.phaseName.${phase}`)}
                          </Badge>
                        ) : (
                          <Badge variant="outline">
                            {t("tenantChange.allDone")}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell col="open" className="text-right">
                        {open.length}
                        {overdue > 0 && (
                          <span className="ml-1 text-destructive">
                            ({t("tenantChange.overdue", { n: overdue })})
                          </span>
                        )}
                      </TableCell>
                      <TableCell col="vacancy" className="text-right">{days}</TableCell>
                      <TableCell col="lost" className="text-right">
                        {c.oldLease && days
                          ? money(
                              lostRent(Number(c.oldLease.rentCold), days),
                              locale,
                              currency,
                            )
                          : "–"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
</ColumnTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
