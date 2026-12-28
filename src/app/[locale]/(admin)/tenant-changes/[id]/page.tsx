import { notFound } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { ArrowLeft, Check, Circle, FileText } from "lucide-react";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { depositInterest } from "@/lib/deposit";
import { PHASES, lostRent, vacancyDays } from "@/lib/tenant-change";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DeleteButton } from "@/components/delete-button";
import { EditChangeDialog, NewRentDialog } from "@/components/tenant-change";
import { rentColdAt } from "@/lib/rent-components";
import { exceedsCap, lettingOptions, type BrakeExemption } from "@/lib/new-letting";
import { unitComparative } from "@/server/rent-index";
import {
  applyNewRent,
  closeTenantChange,
  createProtocol,
  deleteProtocol,
  deleteTenantChange,
  toggleChangeTask,
} from "@/server/actions/tenant-change";

const fullName = (p: { firstName: string; lastName: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(" ");
const DAY = 86_400_000;

/** Mieterwechsel (Issue 06): Termine, Checkliste nach Phasen, Übergabeprotokolle und Kaution. */
export default async function TenantChangePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const now = new Date();
  const m = (x: number) => money(x, locale, currency);

  const c = await prisma.tenantChange.findFirst({
    where: { id, tenantId: user.tenantId },
    include: {
      unit: {
        select: {
          id: true,
          label: true,
          building: { select: { property: { select: { name: true } } } },
        },
      },
      oldLease: {
        include: {
          renters: { include: { person: true } },
          deposit: true,
          adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
        },
      },
      newLease: { include: { renters: { include: { person: true } }, adjustments: { select: { id: true } } } },
      tasks: { orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }] },
      protocols: { orderBy: { date: "asc" } },
    },
  });
  if (!c) notFound();
  const newLeases = await prisma.lease.findMany({
    where: {
      tenantId: user.tenantId,
      unitId: c.unitId,
      NOT: c.oldLeaseId ? { id: c.oldLeaseId } : undefined,
    },
    include: { renters: { include: { person: true } } },
    orderBy: { startDate: "desc" },
  });
  // Neue Miete: Vormiete beim Auszug, Vergleichsmiete der Einheit, Entscheidung aus dem Assistenten
  const prevRent = c.oldLease
    ? rentColdAt(c.oldLease.rentCold, c.oldLease.adjustments, c.moveOut ?? now, c.oldLease.rentColdStart)
    : null;
  const cmp = await unitComparative(user.tenantId, c.unitId, c.moveIn ?? now);
  const perM2 = cmp?.comp?.perM2 ?? null;
  const newRent = c.newRentCold != null ? Number(c.newRentCold) : null;
  const letting = cmp
    ? lettingOptions({
        area: cmp.area,
        prevRent,
        perM2,
        brake: c.newRentBrake,
        exemption: c.newRentBrake ? (c.newRentExempt as BrakeExemption | null) : null,
      })
    : null;
  const days =
    c.moveOut && c.moveOut < now ? vacancyDays(c.moveOut, c.moveIn, now) : 0;
  const dep = c.oldLease?.deposit;
  const depositDue = c.moveOut ? new Date(+c.moveOut + 180 * DAY) : null;

  const dl = (label: string, v: React.ReactNode) => (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{v}</dd>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Button
            variant="ghost"
            size="sm"
            render={<Link href="/tenant-changes" />}
          >
            <ArrowLeft className="size-4" />
            {t("tenantChange.title")}
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("tenantChange.title")} · {c.unit.building.property.name} ·{" "}
            {c.unit.label}
          </h1>
          {c.closedAt && (
            <Badge variant="outline">{t("tenantChange.closed")}</Badge>
          )}
        </div>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            <EditChangeDialog
              change={c}
              newLeases={newLeases.map((l) => ({
                value: l.id,
                label: `${date(l.startDate, df)} · ${l.renters.map((r) => fullName(r.person)).join(", ")}`,
              }))}
            />
            <form action={closeTenantChange}>
              <input type="hidden" name="id" value={c.id} />
              {c.closedAt && <input type="hidden" name="reopen" value="1" />}
              <Button type="submit" size="sm" variant="outline">
                {c.closedAt
                  ? t("tenantChange.reopen")
                  : t("tenantChange.close")}
              </Button>
            </form>
            <DeleteButton
              action={deleteTenantChange}
              id={c.id}
              redirectTo="/tenant-changes"
              description={t("tenantChange.deleteDesc")}
            />
          </div>
        )}
      </div>

      <Card>
        <CardContent className="pt-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
            {dl(
              t("tenantChange.oldTenant"),
              c.oldLease ? (
                <Link
                  href={`/leases/${c.oldLease.id}`}
                  className="hover:underline"
                >
                  {c.oldLease.renters.map((r) => fullName(r.person)).join(", ")}
                </Link>
              ) : (
                "–"
              ),
            )}
            {dl(
              t("tenantChange.newTenant"),
              c.newLease ? (
                <Link
                  href={`/leases/${c.newLease.id}`}
                  className="hover:underline"
                >
                  {c.newLease.renters.map((r) => fullName(r.person)).join(", ")}
                </Link>
              ) : (
                t("tenantChange.searching")
              ),
            )}
            {dl(
              t("tenantChange.noticeReceived"),
              c.noticeReceived ? date(c.noticeReceived, df) : "–",
            )}
            {dl(
              t("tenantChange.noticeEnd"),
              c.noticeEnd ? date(c.noticeEnd, df) : "–",
            )}
            {dl(
              t("tenantChange.moveOut"),
              c.moveOut ? date(c.moveOut, df) : "–",
            )}
            {dl(t("tenantChange.moveIn"), c.moveIn ? date(c.moveIn, df) : "–")}
            {dl(t("tenantChange.vacancy"), `${days} ${t("tenantChange.days")}`)}
            {dl(
              t("tenantChange.lostRent"),
              c.oldLease && days
                ? m(lostRent(Number(c.oldLease.rentCold), days))
                : "–",
            )}
          </dl>
          {c.note && (
            <p className="mt-3 text-sm text-muted-foreground">{c.note}</p>
          )}
        </CardContent>
      </Card>

      {/* Neue Miete (Neuvermietung) */}
      <Card data-testid="new-rent">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("tenantChange.rent.title")}</CardTitle>
          {canWrite && cmp && (
            <NewRentDialog
              changeId={c.id}
              area={cmp.area}
              prevRent={prevRent}
              perM2={perM2}
              initial={{ rent: newRent, brake: c.newRentBrake, exempt: c.newRentExempt }}
              locale={locale}
              currency={currency}
            />
          )}
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {dl(t("tenantChange.rent.prev"), prevRent != null ? m(prevRent) : "–")}
            {dl(
              t("tenantChange.rent.span"),
              letting?.span ? `${m(letting.span.low)} – ${m(letting.span.high)}` : t("tenantChange.rent.noField"),
            )}
            {dl(
              t("tenantChange.rent.cap"),
              !c.newRentBrake
                ? t("tenantChange.rent.noBrake")
                : c.newRentExempt
                  ? t(`tenantChange.rent.exempt.${c.newRentExempt}`)
                  : letting?.cap != null
                    ? m(letting.cap)
                    : t("tenantChange.rent.capUnknown"),
            )}
            {dl(
              t("tenantChange.rent.rent"),
              newRent != null ? (
                <span className="font-medium">
                  {m(newRent)}
                  {cmp ? ` · ${m(newRent / cmp.area)}/m²` : ""}
                </span>
              ) : (
                t("tenantChange.rent.open")
              ),
            )}
          </dl>
          {newRent != null && letting && exceedsCap(newRent, letting) && (
            <p className="text-destructive">{t("tenantChange.rent.overCap", { cap: m(letting.cap!) })}</p>
          )}
          {newRent != null && c.newLease && (
            <div className="flex items-center gap-3">
              <span className="text-muted-foreground">
                {t("tenantChange.rent.inLease", { amount: m(Number(c.newLease.rentCold)) })}
              </span>
              {canWrite &&
                Math.abs(Number(c.newLease.rentCold) - newRent) > 0.005 &&
                c.newLease.adjustments.length === 0 && (
                  <form action={applyNewRent}>
                    <input type="hidden" name="id" value={c.id} />
                    <Button size="sm" type="submit" data-testid="apply-new-rent">
                      {t("tenantChange.rent.apply")}
                    </Button>
                  </form>
                )}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        {/* Checkliste */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("tenantChange.checklist")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {PHASES.map((ph) => {
              const items = c.tasks.filter((x) => x.phase === ph);
              if (!items.length) return null;
              return (
                <div key={ph} className="space-y-1">
                  <h3 className="text-sm font-medium">
                    {t(`tenantChange.phaseName.${ph}`)}
                  </h3>
                  <ul className="space-y-1">
                    {items.map((x) => (
                      <li
                        key={x.id}
                        className="flex items-center gap-2 text-sm"
                      >
                        {canWrite ? (
                          <form action={toggleChangeTask}>
                            <input type="hidden" name="id" value={x.id} />
                            <input
                              type="hidden"
                              name="done"
                              value={x.done ? "0" : "1"}
                            />
                            <Button
                              type="submit"
                              variant="ghost"
                              size="icon"
                              aria-label={
                                x.done
                                  ? t("tenantChange.markOpen")
                                  : t("tenantChange.markDone")
                              }
                              title={
                                x.done
                                  ? t("tenantChange.markOpen")
                                  : t("tenantChange.markDone")
                              }
                            >
                              {x.done ? (
                                <Check className="size-4 text-emerald-600" />
                              ) : (
                                <Circle className="size-4" />
                              )}
                            </Button>
                          </form>
                        ) : x.done ? (
                          <Check className="size-4 text-emerald-600" />
                        ) : (
                          <Circle className="size-4" />
                        )}
                        <span
                          className={`flex-1 ${x.done ? "text-muted-foreground line-through" : ""}`}
                        >
                          {x.itemKey
                            ? t(`tenantChange.item.${x.itemKey}`)
                            : x.title}
                        </span>
                        {x.dueDate && (
                          <span
                            className={`text-xs ${!x.done && x.dueDate < now ? "text-destructive" : "text-muted-foreground"}`}
                          >
                            {date(x.dueDate, df)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="space-y-6">
          {/* Übergabeprotokolle */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("tenantChange.handovers")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {c.protocols.length === 0 && (
                <p className="text-muted-foreground">
                  {t("tenantChange.noProtocols")}
                </p>
              )}
              <ul className="space-y-1">
                {c.protocols.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/tenant-changes/protocol/${p.id}`}
                      className="font-medium hover:underline"
                    >
                      {t(`tenantChange.kind.${p.kind}`)} · {date(p.date, df)}
                    </Link>
                    {p.finalizedAt ? (
                      <Badge variant="outline">
                        {t("tenantChange.finalized")}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">
                        {t("tenantChange.draft")}
                      </Badge>
                    )}
                    {p.documentId && (
                      <a
                        href={`/api/documents/${p.documentId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-muted-foreground hover:underline"
                      >
                        <FileText className="size-4" /> PDF
                      </a>
                    )}
                    {canWrite && (
                      <DeleteButton
                        action={deleteProtocol}
                        id={p.id}
                        description={t("tenantChange.deleteProtocolDesc")}
                      />
                    )}
                  </li>
                ))}
              </ul>
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  {(["AUSZUG", "EINZUG"] as const).map((kind) => {
                    const ok =
                      kind === "AUSZUG" ? !!c.oldLeaseId : !!c.newLeaseId;
                    return (
                      <form key={kind} action={createProtocol}>
                        <input type="hidden" name="changeId" value={c.id} />
                        <input type="hidden" name="kind" value={kind} />
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          disabled={!ok}
                          title={
                            ok ? undefined : t("tenantChange.needNewLease")
                          }
                        >
                          {t(`tenantChange.newProtocol.${kind}`)}
                        </Button>
                      </form>
                    );
                  })}
                </div>
              )}
              {!c.newLeaseId && (
                <p className="text-xs text-muted-foreground">
                  {t("tenantChange.needNewLease")}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Kaution */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("tenantChange.deposit")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {!dep ? (
                <p className="text-muted-foreground">
                  {t("tenantChange.noDeposit")}
                </p>
              ) : (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {dl(t("tenantChange.depositAmount"), m(Number(dep.amount)))}
                  {dl(
                    t("tenantChange.depositInterest"),
                    m(
                      depositInterest(
                        Number(dep.amount),
                        dep.interestRate != null
                          ? Number(dep.interestRate)
                          : null,
                        dep.receivedDate,
                        dep.returnedDate ?? c.moveOut ?? now,
                      ),
                    ),
                  )}
                  {dl(
                    t("tenantChange.depositReturned"),
                    dep.returnedDate ? date(dep.returnedDate, df) : "–",
                  )}
                  {dl(
                    t("tenantChange.depositDue"),
                    depositDue ? (
                      <span
                        className={
                          !dep.returnedDate && depositDue < now
                            ? "text-destructive"
                            : ""
                        }
                      >
                        {date(depositDue, df)}
                      </span>
                    ) : (
                      "–"
                    ),
                  )}
                </dl>
              )}
              {c.oldLease && (
                <Link
                  href={`/leases/${c.oldLease.id}`}
                  className="text-xs hover:underline"
                >
                  {t("tenantChange.toLease")}
                </Link>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
