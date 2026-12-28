import { getTenantCurrency } from "@/lib/tenant-currency";
import { residentialUnit } from "@/lib/rent-history";
import { ArrowLeft, X, Check, FileText } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { depositInterest, depositCap, depositSettlement } from "@/lib/deposit";
import { componentActive, recurringComponentAmountAt } from "@/lib/rent-components";
import { Badge } from "@/components/ui/badge";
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
import {
  LeaseDialog,
  ComponentDialog,
  ComponentAdjustDialog,
  AdjustmentDialog,
  RentIncreaseDialog,
  RentIncreaseRequestDialog,
  RentIncreaseAnswerDialog,
  DepositDialog,
  DepositChargesDialog,
  DepositDeductionDialog,
  RenterDatesDialog,
  RenterDialog,
  OccupancyDialog,
  ReductionDialog,
  ResidentDialog,
} from "@/components/lease-dialogs";
import { DeleteButton } from "@/components/delete-button";
import { LinkedDocs } from "@/components/document-dialog";
import { NoteCards, NoteDialog } from "@/components/notes";
import { WohnungsgeberDialog } from "@/components/wohnungsgeber-dialog";
import { configuredProviders } from "@/server/letters";
import { capBaseFor, initialRent, requestInfo } from "@/lib/rent-increase-db";
import { consentDeadlines } from "@/lib/rent-increase";
import { rentCheckForLease } from "@/server/rent-index";
import { RentIndexCard } from "@/components/rent-index-check";
import { LeaseHandoversCard, StartChangeDialog } from "@/components/tenant-change";
import {
  deleteLease,
  deleteRenter,
  deleteOccupancy,
  deleteComponent,
  deleteAdjustment,
  applyAdjustment,
  deleteDeposit,
  deleteDepositDeduction,
  deleteReduction,
  deleteResident,
} from "@/server/actions/leases";

export default async function LeaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);

  const wgTenant = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true, address: true } });
  const lease = await prisma.lease.findFirst({
    where: { id, tenantId: user.tenantId },
    include: {
      unit: { include: { building: { include: { property: true } } } },
      renters: { include: { person: true } },
      components: { orderBy: [{ type: "asc" }, { effectiveDate: { sort: "asc", nulls: "first" } }] },
      occupancies: { orderBy: { validFrom: "asc" } },
      reductions: { orderBy: { from: "asc" } },
      residents: { include: { person: { select: { firstName: true, lastName: true } } }, orderBy: [{ moveIn: { sort: "asc", nulls: "first" } }] },
      documents: { select: { id: true, name: true, category: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      notes: { include: { _count: { select: { documents: true } } }, orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }] },
      adjustments: { orderBy: { effectiveDate: "asc" } },
      deposit: { include: { account: true, deductions: { orderBy: { createdAt: "asc" } } } },
      charges: { where: { type: "KAUTION" }, select: { amount: true, dueDate: true, payments: { select: { amount: true } } }, orderBy: { dueDate: "asc" } },
    },
  });
  if (!lease) notFound();

  const [persons, units, kautionAccounts, customDefs] = await Promise.all([
    prisma.person.findMany({
      where: { tenantId: user.tenantId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    prisma.unit.findMany({
      where: { tenantId: user.tenantId },
      include: { building: { include: { property: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.account.findMany({
      where: { tenantId: user.tenantId, type: "KAUTION" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.customFieldDef.findMany({
      where: { tenantId: user.tenantId, entity: "LEASE" },
      orderBy: { createdAt: "asc" },
      select: { key: true, label: true },
    }),
  ]);
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));
  const unitOpts = units.map((u) => ({
    value: u.id,
    label: `${u.building.property.name} · ${u.building.name} · ${u.label}`,
  }));
  const accountOpts = kautionAccounts.map((a) => ({ value: a.id, label: a.name }));

  const warm = Number(lease.rentCold) + recurringComponentAmountAt(lease.components, new Date());

  // Mieterhöhung mit Zustimmung (#155): Versandstand/Zugang je Erhöhung, Vorschläge für den Dialog
  const increases = new Map(
    (await requestInfo(lease.adjustments)).map((info, i) => [lease.adjustments[i].id, info] as const),
  );
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const effectiveGuess = consentDeadlines(new Date(Date.now() + 3 * 86_400_000)).effectiveFrom;
  const rentSteps = lease.adjustments
    .filter((a) => a.applied || (a.type === "ZUSTIMMUNG" && a.status === "ZUGESTIMMT"))
    .map((a) => ({ effectiveDate: a.effectiveDate, newRentCold: Number(a.newRentCold) }));
  const startRent = initialRent(Number(lease.rentCold), lease.adjustments, lease.rentColdStart);
  const capBaseGuess = capBaseFor(effectiveGuess, rentSteps, initialRent(Number(lease.rentCold), lease.adjustments, lease.rentColdStart));
  // Vergleichsmiete laut Mietspiegel (Issue 04); null bei Gewerbe, Staffel- oder Indexmiete
  const rentCheck = await rentCheckForLease(user.tenantId, lease.id);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" render={<Link href="/leases" />}>
            <ArrowLeft className="size-4" />
            {t("leases.title")}
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">
            {lease.unit.building.property.name} · {lease.unit.label}
          </h1>
          <p className="text-sm text-muted-foreground">
            {date(lease.startDate, df)} – {lease.endDate ? date(lease.endDate, df) : t("leases.unlimited")}
          </p>
          {lease.note && <p className="mt-2 max-w-2xl whitespace-pre-line text-sm">{lease.note}</p>}
        </div>
        <div className="flex gap-1">
          {/* Mieterwechsel (Issue 06) */}
          {!lease.endDate || lease.endDate >= new Date() ? <StartChangeDialog leases={[]} leaseId={lease.id} /> : null}
          <WohnungsgeberDialog
            leaseId={lease.id}
            name={wgTenant?.name ?? ""}
            address={wgTenant?.address ?? ""}
            // Ort der Unterschrift: Ort der Verwaltungsanschrift („…, 12345 Berlin“), sonst Ort des Objekts (#55)
            place={/\b\d{4,5}\s+([^,]+)$/.exec(wgTenant?.address ?? "")?.[1]?.trim() ?? lease.unit.building.property.city}
            today={date(new Date(), df)}
            renterEmails={lease.renters.map((r) => r.person.email).filter((e): e is string => !!e)}
            providers={await configuredProviders(user.tenantId)}
          />
          <LeaseDialog
            units={unitOpts}
            customDefs={customDefs}
            lease={{
              id: lease.id,
              unitId: lease.unitId,
              startDate: lease.startDate,
              endDate: lease.endDate,
              rentCold: String(lease.rentCold),
              rentColdStart: lease.rentColdStart != null ? String(lease.rentColdStart) : "",
              personCount: lease.personCount,
              noticePeriodM: lease.noticePeriodM,
              paymentReference: lease.paymentReference,
              note: lease.note,
              custom: (lease.custom as Record<string, string>) ?? {},
            }}
          />
          <DeleteButton action={deleteLease} id={lease.id} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Mieter */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("renter.title")}</CardTitle>
            <RenterDialog leaseId={lease.id} persons={personOpts} />
          </CardHeader>
          <CardContent className="space-y-2">
            {lease.renters.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("renter.empty")}</p>
            ) : (
              lease.renters.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <span className="text-sm">
                    {r.person.firstName} {r.person.lastName}
                    {r.person.email ? ` · ${r.person.email}` : ""}
                    {(r.moveIn || r.moveOut) && (
                      <span className="block text-xs text-muted-foreground">
                        {[r.moveIn && t("renter.movedIn", { date: date(r.moveIn, df) }), r.moveOut && t("renter.movedOut", { date: date(r.moveOut, df) })]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center">
                    <RenterDatesDialog id={r.id} moveIn={r.moveIn} moveOut={r.moveOut} />
                    <form action={deleteRenter}>
                      <input type="hidden" name="id" value={r.id} />
                      <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                        <X className="size-4" />
                      </Button>
                    </form>
                  </span>
                </div>
              ))
            )}
            {/* Mitbewohner ohne Vertragspartei-Status */}
            <div className="space-y-1.5 border-t pt-3" data-testid="residents">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{t("resident.title")}</span>
                <ResidentDialog leaseId={lease.id} persons={personOpts} />
              </div>
              {lease.residents.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm" data-testid={`resident-${r.id}`}>
                  <span>
                    {r.person ? `${r.person.firstName ?? ""} ${r.person.lastName}`.trim() : r.name}
                    {r.note && <span className="text-muted-foreground"> · {r.note}</span>}
                    {(r.moveIn || r.moveOut) && (
                      <span className="block text-xs text-muted-foreground">
                        {[r.moveIn && t("resident.movedIn", { date: date(r.moveIn, df) }), r.moveOut && t("resident.movedOut", { date: date(r.moveOut, df) })]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center">
                    <ResidentDialog leaseId={lease.id} persons={personOpts} resident={r} />
                    <form action={deleteResident}>
                      <input type="hidden" name="id" value={r.id} />
                      <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                        <X className="size-4" />
                      </Button>
                    </form>
                  </span>
                </div>
              ))}
            </div>
            {/* Personenzahl je Zeitraum für die Umlage nach Personen (#90) */}
            <div className="space-y-1.5 border-t pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{t("leases.occupancy")}</span>
                <OccupancyDialog leaseId={lease.id} />
              </div>
              <div className="flex items-center justify-between rounded-md border px-3 py-1.5 text-sm">
                <span>
                  {t("leases.occupancyStart", { date: date(lease.startDate, df) })}
                </span>
                <span className="font-medium">{t("leases.persons", { count: lease.personCount })}</span>
              </div>
              {lease.occupancies.map((o) => (
                <div key={o.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm">
                  <span>{t("leases.occupancyFromDate", { date: date(o.validFrom, df) })}</span>
                  <span className="flex items-center gap-1">
                    <span className="font-medium">{t("leases.persons", { count: o.persons })}</span>
                    <form action={deleteOccupancy}>
                      <input type="hidden" name="id" value={o.id} />
                      <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                        <X className="size-4" />
                      </Button>
                    </form>
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Kaution */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("deposit.title")}</CardTitle>
            <DepositDialog
              leaseId={lease.id}
              accounts={accountOpts}
              deposit={
                lease.deposit
                  ? {
                      id: lease.deposit.id,
                      type: lease.deposit.type,
                      amount: String(lease.deposit.amount),
                      accountId: lease.deposit.accountId,
                      interestRate: lease.deposit.interestRate ? String(lease.deposit.interestRate) : null,
                      receivedDate: lease.deposit.receivedDate,
                      returnedDate: lease.deposit.returnedDate,
                    }
                  : undefined
              }
            />
          </CardHeader>
          <CardContent>
            {!lease.deposit ? (
              <p className="text-sm text-muted-foreground">{t("deposit.empty")}</p>
            ) : (
              (() => {
                const dep = lease.deposit;
                const interest = depositInterest(
                  Number(dep.amount),
                  dep.interestRate ? Number(dep.interestRate) : null,
                  dep.receivedDate,
                  dep.returnedDate,
                );
                const cap = depositCap(initialRent(Number(lease.rentCold), lease.adjustments, lease.rentColdStart) ?? Number(lease.rentCold));
                const overCap = ["WOHNUNG", "ZIMMER"].includes(lease.unit.type) && Number(dep.amount) > cap + 0.005;
                const due = lease.charges.reduce((s, c) => s + Number(c.amount), 0);
                const paid = lease.charges.reduce((s, c) => s + c.payments.reduce((x, p) => x + Number(p.amount), 0), 0);
                const settle = depositSettlement(Number(dep.amount), interest, dep.deductions);
                const settling = !!dep.returnedDate || dep.deductions.length > 0;
                return (
                  <div className="space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="space-y-0.5 text-sm">
                      <div className="font-medium">{money(Number(dep.amount), locale, currency)}</div>
                      <div className="text-muted-foreground">
                        {t(`depositType.${dep.type}`)}
                        {dep.account ? ` · ${dep.account.name}` : ""}
                        {dep.receivedDate ? ` · ${date(dep.receivedDate, df)}` : ""}
                      </div>
                      {interest > 0 && (
                        <div className="text-muted-foreground">
                          {t("deposit.interest")}: {money(interest, locale, currency)} ·{" "}
                          {t("deposit.total")}: {money(Number(dep.amount) + interest, locale, currency)}
                        </div>
                      )}
                      {dep.returnedDate && (
                        <div className="text-xs text-muted-foreground">
                          {t("deposit.returnedDate")}: {date(dep.returnedDate, df)}
                        </div>
                      )}
                      {overCap && (
                        <div className="text-xs text-amber-600 dark:text-amber-400">{t("deposit.overCap", { cap: money(cap, locale, currency) })}</div>
                      )}
                    </div>
                    <DeleteButton action={deleteDeposit} id={dep.id} />
                  </div>
                  {/* Eingang der Kaution über Sollstellungen (Raten) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                    {lease.charges.length > 0 ? (
                      <span>
                        {t("deposit.paidOf", { paid: money(paid, locale, currency), due: money(due, locale, currency) })}
                        {paid + 0.005 >= due ? (
                          <Badge variant="outline" className="ml-2">{t("deposit.paidFull")}</Badge>
                        ) : (
                          <span className="ml-2 text-xs text-muted-foreground">
                            {t("deposit.installmentsOpen", { n: lease.charges.filter((c) => c.payments.reduce((x, p) => x + Number(p.amount), 0) + 0.005 < Number(c.amount)).length })}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{t("deposit.noCharges")}</span>
                    )}
                    {lease.charges.length === 0 && Number(dep.amount) > 0 && <DepositChargesDialog leaseId={lease.id} />}
                  </div>
                  {/* Kautionsabrechnung beim Auszug */}
                  <div className="space-y-1.5 border-t pt-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{t("deposit.settlement")}</span>
                      <DepositDeductionDialog depositId={dep.id} />
                    </div>
                    {settling ? (
                      <>
                        <div className="flex justify-between"><span>{t("deposit.total")}</span><span>{money(settle.total, locale, currency)}</span></div>
                        {dep.deductions.map((d) => (
                          <div key={d.id} className="flex items-center justify-between gap-2">
                            <span>
                              {d.label} <span className="text-xs text-muted-foreground">({t(`depositDeduction.${d.kind}`)})</span>
                            </span>
                            <span className="flex items-center gap-1">
                              −{money(Number(d.amount), locale, currency)}
                              <form action={deleteDepositDeduction}>
                                <input type="hidden" name="id" value={d.id} />
                                <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                                  <X className="size-4" />
                                </Button>
                              </form>
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between border-t pt-1.5 font-medium" data-testid="deposit-payout">
                          <span>{settle.payout >= 0 ? t("deposit.payout") : t("deposit.claim")}</span>
                          <span>{money(Math.abs(settle.payout), locale, currency)}</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                  </div>
                );
              })()
            )}
          </CardContent>
        </Card>
      </div>

      {/* Miet-Bestandteile */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">
            {t("rentComponent.title")} · {t("leases.warmRent")}: {money(warm, locale, currency)}
          </CardTitle>
          <ComponentDialog leaseId={lease.id} />
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableBody>
              <TableRow>
                <TableCell className="font-medium">{t("leases.coldRent")}</TableCell>
                <TableCell className="text-right">{money(Number(lease.rentCold), locale, currency)}</TableCell>
                <TableCell className="w-12" />
              </TableRow>
              {lease.components.map((c) => (
                <TableRow key={c.id} className={componentActive(c, new Date()) ? undefined : "text-muted-foreground"}>
                  <TableCell>
                    {t(`rentComponentType.${c.type}`)}
                    {c.note ? ` · ${c.note}` : ""}
                    {c.effectiveDate ? ` · ${t("rentComponent.from")} ${date(c.effectiveDate, df)}` : ""}
                    {c.endDate ? ` · ${t("rentComponent.until")} ${date(c.endDate, df)}` : ""}
                  </TableCell>
                  <TableCell className="text-right">{money(Number(c.amount), locale, currency)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      {!c.endDate && <ComponentAdjustDialog id={c.id} amount={Number(c.amount)} />}
                      <DeleteButton action={deleteComponent} id={c.id} />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {rentCheck && <RentIndexCard check={rentCheck} locale={locale} currency={currency} df={df} />}
      <LeaseHandoversCard tenantId={user.tenantId} leaseId={lease.id} df={df} />

      {/* Mietanpassungen */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("adjustment.title")}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <RentIncreaseDialog
              leaseId={lease.id}
              effectiveGuess={iso(effectiveGuess)}
              capBase={capBaseGuess}
              capPercent={lease.unit.building.property.rentCapPercent}
            />
            <AdjustmentDialog leaseId={lease.id} residential={residentialUnit(lease.unit.type)} />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {lease.adjustments.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("adjustment.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("fields.type")}</TableHead>
                  <TableHead>{t("adjustment.effectiveDate")}</TableHead>
                  <TableHead className="text-right">{t("adjustment.newRent")}</TableHead>
                  <TableHead>{t("leases.status")}</TableHead>
                  <TableHead className="w-28 text-right">{t("common.actions")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Mietverlauf ab Vertragsbeginn (#305): Anfangsmiete vor der ersten Anpassung */}
                <TableRow>
                  <TableCell className="text-muted-foreground">{t("adjustment.start")}</TableCell>
                  <TableCell>{date(lease.startDate, df)}</TableCell>
                  <TableCell className="text-right">
                    {startRent != null ? money(startRent, locale, currency) : <span className="text-muted-foreground">{t("adjustment.startUnknown")}</span>}
                  </TableCell>
                  <TableCell />
                  <TableCell />
                </TableRow>
                {lease.adjustments.map((a) => {
                  const inc = a.type === "ZUSTIMMUNG" ? increases.get(a.id) : undefined;
                  return (
                  <TableRow key={a.id}>
                    <TableCell className="whitespace-normal">
                      {t(`adjustmentType.${a.type}`)}
                      {a.reason && <div className="max-w-64 truncate text-xs text-muted-foreground" title={a.reason}>{a.reason}</div>}
                    </TableCell>
                    <TableCell>
                      {/* vor der Zustimmung: aus dem Zugang berechnet, sonst der geplante Tag */}
                      {date(inc?.deadlines && inc.state !== "ZUGESTIMMT" ? inc.deadlines.effectiveFrom : a.effectiveDate, df)}
                      {inc && !inc.deadlines && <div className="text-xs text-muted-foreground">{t("rentIncrease.planned")}</div>}
                    </TableCell>
                    <TableCell className="text-right">{money(Number(a.newRentCold), locale, currency)}</TableCell>
                    <TableCell className="whitespace-normal">
                      {inc ? (
                        <div className="space-y-0.5">
                          <Badge variant={inc.state === "ABGELEHNT" || inc.state === "KEINE_ANTWORT" ? "destructive" : inc.state === "ZUGESTIMMT" ? "secondary" : "outline"}>
                            {a.applied ? t("adjustment.applied") : t(`rentIncrease.state.${inc.state}`)}
                          </Badge>
                          {inc.channel && <div className="text-xs text-muted-foreground">{t(inc.channel === "EMAIL" ? "rentIncrease.channelEmail" : "rentIncrease.channelLetter")}</div>}
                          {inc.receivedAt && inc.deadlines && (
                            <div className="text-xs text-muted-foreground">
                              {t("rentIncrease.deadlines", {
                                received: date(inc.receivedAt, df),
                                until: date(inc.deadlines.considerUntil, df),
                                from: date(inc.deadlines.effectiveFrom, df),
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        <Badge variant={a.applied ? "secondary" : "outline"}>
                          {a.applied ? t("adjustment.applied") : t("adjustment.planned")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {inc && inc.state === "ENTWURF" && !inc.channel && <RentIncreaseRequestDialog id={a.id} />}
                        {inc && !a.applied && (inc.state !== "ENTWURF" || !inc.channel) && (
                          <RentIncreaseAnswerDialog id={a.id} receivedAt={inc.receivedAt ? iso(inc.receivedAt) : undefined} />
                        )}
                        {inc && inc.state === "ENTWURF" && inc.channel && (
                          <Button variant="ghost" size="sm" render={<Link href={inc.channel === "EMAIL" ? "/communication?box=out" : "/communication?box=letters"} />}>
                            {t("rentIncrease.openDraft")}
                          </Button>
                        )}
                        {!a.applied && (!inc || inc.state === "ZUGESTIMMT") && (
                          <form action={applyAdjustment}>
                            <input type="hidden" name="id" value={a.id} />
                            <Button type="submit" variant="ghost" size="icon" aria-label={t("adjustment.apply")}>
                              <Check className="size-4" />
                            </Button>
                          </form>
                        )}
                        <DeleteButton action={deleteAdjustment} id={a.id} />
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

      {/* Mietminderung: wirkt auf die monatliche Sollstellung */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("reduction.title")}</CardTitle>
          <ReductionDialog leaseId={lease.id} />
        </CardHeader>
        {lease.reductions.length > 0 && (
          <CardContent className="p-0">
            <Table data-testid="reductions">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("reduction.period")}</TableHead>
                  <TableHead>{t("reduction.extent")}</TableHead>
                  <TableHead>{t("reduction.reason")}</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lease.reductions.map((r) => (
                  <TableRow key={r.id} data-testid={`reduction-${r.id}`}>
                    <TableCell className="tabular-nums">
                      {date(r.from, df)} – {r.to ? date(r.to, df) : t("reduction.open")}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {r.pct != null
                        ? `${Number(r.pct).toLocaleString(locale)} % ${r.warm ? t("reduction.ofWarm") : t("reduction.ofCold")}`
                        : `${money(Number(r.amount), locale, currency)} / ${t("reduction.month")}`}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.reason ?? "–"}</TableCell>
                    <TableCell className="text-right">
                      <span className="flex justify-end">
                        <ReductionDialog leaseId={lease.id} reduction={r} />
                        <form action={deleteReduction}>
                          <input type="hidden" name="id" value={r.id} />
                          <Button type="submit" variant="ghost" size="icon" aria-label={t("common.delete")}>
                            <X className="size-4" />
                          </Button>
                        </form>
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        )}
      </Card>

      {/* Interne Notizen zum Mietvertrag (#249) */}
      <Card data-testid="lease-notes">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("notes.title")}</CardTitle>
          {roleAllows(user.role, WRITE_ROLES) && <NoteDialog preset={{ leaseId: lease.id }} />}
        </CardHeader>
        <CardContent>
          <NoteCards canWrite={roleAllows(user.role, WRITE_ROLES)} notes={lease.notes.map((n) => ({ ...n, documentCount: n._count.documents }))} />
        </CardContent>
      </Card>

      {/* Mietvertrag, Nachträge, Übergabeprotokolle direkt am Vertrag (#99) */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("documents.title")}</CardTitle>
          <LinkedDocs
            link={`lease:${lease.id}`}
            count={0}
            preset={{
              propertyId: lease.unit.building.property.id,
              unitId: lease.unitId,
              personId: lease.renters[0]?.personId ?? null,
              category: "VERTRAG",
            }}
          />
        </CardHeader>
        <CardContent className="space-y-1.5">
          {lease.documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("documents.noneLinked")}</p>
          ) : (
            lease.documents.map((d) => (
              <a
                key={d.id}
                href={`/api/documents/${d.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <FileText className="size-4 shrink-0" />
                  <span className="truncate">{d.name}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t(`documentCategory.${d.category}`)} · {date(d.createdAt, df)}
                </span>
              </a>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
