import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, decimal } from "@/lib/format";
import { checkMeaTotal } from "@/lib/weg-validation";
import { computeWeg } from "@/server/weg";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvMoney, csvNumber, unitSortKey } from "@/lib/data-table";
import { OwnerDialog, PlanDialog, ReserveDialog, ReserveTxDialog, SubcommunityDialog } from "@/components/weg-dialogs";
import { WegObligations, type ObligationSearchParams } from "@/components/weg-obligations";
import { CostDialog } from "@/components/cost-dialog";
import { LinkedDocs } from "@/components/document-dialog";
import { DeleteButton } from "@/components/delete-button";
import { deleteOwner, deleteReserve, deleteReserveTx, deleteSubcommunity } from "@/server/actions/weg";
import { deleteCost } from "@/server/actions/costs";
import { Link } from "@/i18n/navigation";
import { Printer } from "lucide-react";

export default async function WegPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string; year?: string } & ObligationSearchParams>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const tenantId = user.tenantId;

  const wegProps = await prisma.property.findMany({
    where: { tenantId, management: "WEG" },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, meaTotal: true },
  });

  const propertyId = sp.propertyId || wegProps[0]?.id;
  const currentYear = new Date().getFullYear();
  const requestedYear = Number(sp.year);
  const year = Number.isInteger(requestedYear) && requestedYear >= 1000 && requestedYear <= 9998
    ? requestedYear : currentYear;
  const years = Array.from({ length: 7 }, (_, i) => currentYear + 1 - i);
  if (!years.includes(year)) years.push(year);

  if (!propertyId) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("weg.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("weg.subtitle")}</p>
        </div>
        <p className="text-sm text-muted-foreground">{t("weg.noWeg")}</p>
      </div>
    );
  }

  const [weg, persons, buildings] = await Promise.all([
    computeWeg(tenantId, propertyId, year),
    prisma.person.findMany({ where: { tenantId }, orderBy: [{ lastName: "asc" }] }),
    prisma.building.findMany({ where: { tenantId, propertyId }, select: { id: true, name: true } }),
  ]);
  const buildingName = new Map(buildings.map((b) => [b.id, b.name]));
  const { owners, units, subcommunities, scopes, costs, actualTotal, reserves, unassigned } = weg;

  // Validierung: Summe der Einheiten-MEA gegen Soll des Objekts
  const meaTotalSoll = wegProps.find((p) => p.id === propertyId)?.meaTotal ?? 1000;
  const meaCheck = checkMeaTotal(units.map((u) => u.mea), meaTotalSoll);
  const assetsTotal = reserves.reduce((a, x) => a + x.yearEndBalance, 0);

  const subName = new Map(subcommunities.map((s) => [s.id, s.name]));
  const scopeLabel = (id: string | null) => (id ? (subName.get(id) ?? "—") : t("weg.wholeCommunity"));
  const unitOpts = units.map((u) => ({ value: u.id, label: u.label }));
  const subOpts = subcommunities.map((s) => ({ value: s.id, label: s.name }));
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));
  const unitById = new Map(units.map((u) => [u.id, u]));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("weg.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("weg.subtitle")}</p>
        </div>
        {actualTotal > 0 && (
          <Button
            variant="outline"
            size="sm"
            render={<Link href={`/print/weg?propertyId=${propertyId}&year=${year}`} target="_blank" />}
          >
            <Printer className="size-4" />
            {t("print.printPdf")}
          </Button>
        )}
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("weg.property")}</label>
          <select name="propertyId" defaultValue={propertyId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {wegProps.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("statements.year")}</label>
          <select name="year" defaultValue={year} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {years.map((y) => (<option key={y} value={y}>{y}</option>))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
      </form>

      {/* MEA-Prüfung */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            {t("weg.meaCheck")}
          </CardTitle>
          <Badge variant={meaCheck.ok ? "secondary" : "destructive"}>
            {decimal(meaCheck.sum, locale)} / {decimal(meaCheck.meaTotal, locale)} ‰ {meaCheck.ok ? "✓" : `(${meaCheck.diff > 0 ? "+" : ""}${decimal(meaCheck.diff, locale)})`}
          </Badge>
        </CardHeader>
        {!meaCheck.ok && (
          <CardContent className="pt-0">
            <p className="text-sm text-destructive">{t("weg.meaMismatch")}</p>
          </CardContent>
        )}
      </Card>

      {/* Untergemeinschaften (#42) */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">{t("weg.subcommunities")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("weg.subcommunitiesHint")}</p>
          </div>
          <SubcommunityDialog propertyId={propertyId} units={unitOpts} />
        </CardHeader>
        <CardContent className="space-y-2">
          {subcommunities.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("weg.noSubcommunities")}</p>
          ) : (
            scopes
              .filter((s) => s.id)
              .map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium">{s.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {s.units.length ? s.units.map((u) => u.label).join(", ") : t("weg.noUnitsAssigned")}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge variant="outline">
                      {t("weg.meaBasis")}: {decimal(s.meaSum, locale)}
                    </Badge>
                    <SubcommunityDialog
                      propertyId={propertyId}
                      units={unitOpts}
                      subcommunity={{ id: s.id!, name: s.name!, unitIds: s.units.map((u) => u.id) }}
                    />
                    <DeleteButton action={deleteSubcommunity} id={s.id!} />
                  </div>
                </div>
              ))
          )}
        </CardContent>
      </Card>

      {/* Eigentümer & MEA */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">
            {t("weg.owners")} · {t("weg.totalMea")}: {decimal(meaCheck.sum, locale)}
          </CardTitle>
          <OwnerDialog units={unitOpts} persons={personOpts} />
        </CardHeader>
        <CardContent className="p-0">
          {owners.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("weg.noOwners")}</p>
          ) : (
            <DataTable id="owners" csvName={t("weg.owners")} csvColumns={[t("fields.lastName"), t("fields.firstName"), t("leases.unit"), t("weg.subcommunity"), "MEA", t("weg.share"), t("weg.monthlyHausgeld")]} defaultSort="unit:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="owner">{t("weg.owners")}</SortHead>
                  <SortHead col="unit">{t("leases.unit")}</SortHead>
                  {subcommunities.length > 0 && <SortHead col="sub">{t("weg.subcommunity")}</SortHead>}
                  <SortHead col="mea" firstDir="desc" className="text-right">MEA</SortHead>
                  <SortHead col="share" firstDir="desc" className="text-right">{t("weg.share")}</SortHead>
                  <SortHead col="hausgeld" firstDir="desc" className="text-right">{t("weg.monthlyHausgeld")}</SortHead>
                  <SortHead csv={false} className="w-16 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7}>
                {owners.map((o) => (
                  <DataRow key={o.id} sort={{ owner: `${o.person.lastName} ${o.person.firstName}`, unit: unitSortKey("", o.unit.label), sub: o.unit.subcommunityId ? subName.get(o.unit.subcommunityId) : null, mea: o.unit.mea == null ? null : Number(o.unit.mea), share: Number(o.share), hausgeld: o.line.hausgeld }} search={`${o.person.firstName} ${o.person.lastName} ${o.unit.label}`}
                    csv={[
                      o.person.lastName, o.person.firstName, o.unit.label, (o.unit.subcommunityId && subName.get(o.unit.subcommunityId)) || "",
                      o.unit.mea == null ? "" : csvNumber(Number(o.unit.mea), locale), csvNumber(Number(o.share), locale), csvMoney(o.line.hausgeld / 12, locale),
                    ]}>
                    <TableCell className="font-medium">
                      {o.person.firstName} {o.person.lastName}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{o.unit.label}</TableCell>
                    {subcommunities.length > 0 && (
                      <TableCell className="text-muted-foreground">
                        {o.unit.subcommunityId ? subName.get(o.unit.subcommunityId) : "—"}
                      </TableCell>
                    )}
                    <TableCell className="text-right">{decimal(o.unit.mea, locale)}</TableCell>
                    <TableCell className="text-right">{decimal(o.share, locale)}‰</TableCell>
                    <TableCell className="text-right">{money(o.line.hausgeld / 12, locale, currency)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <DeleteButton action={deleteOwner} id={o.id} />
                      </div>
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>

      {/* Wirtschaftsplan je Kreis */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("weg.plan")} {year}
          </CardTitle>
          {subcommunities.length > 0 && <p className="text-xs text-muted-foreground">{t("weg.planHint")}</p>}
        </CardHeader>
        <CardContent className="space-y-2">
          {scopes.map((s) => (
            <div key={s.id ?? "all"} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
              <div>
                <span className="font-medium">{scopeLabel(s.id)}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {s.hasPlan ? `${t("weg.planTotal")}: ${money(s.planTotal, locale, currency)}` : t("weg.noPlan")}
                  {s.id && ` · ${t("weg.meaBasis")} ${decimal(s.meaSum, locale)}`}
                </span>
              </div>
              <PlanDialog
                propertyId={propertyId}
                year={year}
                subcommunity={s.id ? { id: s.id, name: s.name! } : undefined}
                plan={s.hasPlan ? { totalAmount: String(s.planTotal), note: s.planNote } : undefined}
              />
            </div>
          ))}
        </CardContent>
      </Card>

      {weg.property && (
        <WegObligations tenantId={tenantId} propertyId={propertyId} year={year}
          canWrite={roleAllows(user.role, WRITE_ROLES)} searchParams={sp}
          owners={owners.map((owner) => ({
            value: owner.id,
            unitId: owner.unitId,
            personId: owner.personId,
            label: `${owner.unit.label} · ${`${owner.person.firstName} ${owner.person.lastName}`.trim()}`,
          }))} />
      )}

      {/* Jahresabrechnung */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">
            {t("weg.annual")} {year} · {t("weg.actualTotal")}: {money(actualTotal, locale, currency)}
          </CardTitle>
          <CostDialog propertyId={propertyId} year={year} subcommunities={subOpts} />
        </CardHeader>
        <CardContent className="space-y-4 p-0">
          {costs.length > 0 && (
            <DataTable id="costs" defaultSort="item:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="item">{t("weg.costItem")}</SortHead>
                  <SortHead col="scope">{t("weg.scope")}</SortHead>
                  <SortHead col="method">{t("statements.method")}</SortHead>
                  <SortHead col="amount" firstDir="desc" className="text-right">{t("fields.amount")}</SortHead>
                  <SortHead className="w-16" />
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {costs.map((c) => (
                  <DataRow key={c.id} sort={{ item: `${t(`costType.${c.type}`)} ${c.note ?? ""}`, scope: scopeLabel(c.subcommunityId), method: t(`allocationMethod.${c.method}`), amount: Number(c.amount) }} search={`${t(`costType.${c.type}`)} ${c.note ?? ""} ${scopeLabel(c.subcommunityId)}`}>
                    <TableCell className="font-medium">
                      {t(`costType.${c.type}`)}
                      {c.note && <span className="font-normal text-muted-foreground"> · {c.note}</span>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={c.subcommunityId ? "outline" : "secondary"}>{scopeLabel(c.subcommunityId)}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {t(`allocationMethod.${c.method}`)}
                      {c.buildingId && <> · {t("statements.onlyBuilding", { name: buildingName.get(c.buildingId) ?? "?" })}</>}
                      {c.unitTypes.length > 0 && <> · {c.unitTypes.map((u) => t(`unitType.${u}`)).join(", ")}</>}
                    </TableCell>
                    <TableCell className="text-right">{money(Number(c.amount), locale, currency)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <LinkedDocs link={`cost:${c.id}`} count={c._count.documents} preset={{ propertyId, category: "RECHNUNG" }} />
                        <CostDialog
                          propertyId={propertyId}
                          year={year}
                          subcommunities={subOpts}
                          cost={{
                            ...c, amount: Number(c.amount), co2Cost: c.co2Cost == null ? null : Number(c.co2Cost),
                            taxDeductible: c.taxDeductible == null ? null : Number(c.taxDeductible),
                            s35aAmount: c.s35aAmount == null ? null : Number(c.s35aAmount),
                            shares: Object.fromEntries(c.unitShares.map((s) => [s.unitId, Number(s.value)])),
                          }}
                        />
                        <DeleteButton action={deleteCost} id={c.id} />
                      </div>
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
          {owners.length === 0 || actualTotal === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("weg.noActual")}</p>
          ) : (
            <DataTable id="actual" csvName={t("weg.title")} csvColumns={[t("fields.lastName"), t("fields.firstName"), t("leases.unit"), t("statements.allocated"), t("weg.yearlyHausgeld"), t("statements.balance")]} defaultSort="unit:asc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="owner">{t("weg.owners")}</SortHead>
                  <SortHead col="unit">{t("leases.unit")}</SortHead>
                  <SortHead col="allocated" firstDir="desc" className="text-right">{t("statements.allocated")}</SortHead>
                  <SortHead col="hausgeld" firstDir="desc" className="text-right">{t("weg.yearlyHausgeld")}</SortHead>
                  <SortHead col="balance" firstDir="desc" className="text-right">{t("statements.balance")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {owners.map((o) => (
                  <DataRow key={o.id} sort={{ owner: `${o.person.lastName} ${o.person.firstName}`, unit: unitSortKey("", o.unit.label), allocated: o.line.allocated, hausgeld: o.line.hausgeld, balance: o.line.balance }} search={`${o.person.firstName} ${o.person.lastName} ${o.unit.label}`}
                    csv={[o.person.lastName, o.person.firstName, o.unit.label, csvMoney(o.line.allocated, locale), csvMoney(o.line.hausgeld, locale), csvMoney(o.line.balance, locale)]}>
                    <TableCell className="font-medium">
                      {o.person.firstName} {o.person.lastName}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{o.unit.label}</TableCell>
                    <TableCell className="text-right">{money(o.line.allocated, locale, currency)}</TableCell>
                    <TableCell className="text-right">{money(o.line.hausgeld, locale, currency)}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={o.line.balance >= 0 ? "secondary" : "destructive"}>
                        {money(o.line.balance, locale, currency)}
                      </Badge>
                    </TableCell>
                  </DataRow>
                ))}
                {unassigned.map((x) => (
                  <TableRow key={x.unit.id} className="text-muted-foreground"
                    data-csv-row={JSON.stringify([t("weg.noOwnerUnit"), "", unitById.get(x.unit.id)?.label ?? "", csvMoney(x.allocated, locale), csvMoney(x.hausgeld, locale), ""])}>
                    <TableCell>{t("weg.noOwnerUnit")}</TableCell>
                    <TableCell>{unitById.get(x.unit.id)?.label}</TableCell>
                    <TableCell className="text-right">{money(x.allocated, locale, currency)}</TableCell>
                    <TableCell className="text-right">{money(x.hausgeld, locale, currency)}</TableCell>
                    <TableCell />
                  </TableRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Rücklagen */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("weg.reserves")}</CardTitle>
            <ReserveDialog propertyId={propertyId} subcommunities={subOpts} />
          </CardHeader>
          <CardContent className="space-y-4">
            {reserves.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("weg.noReserves")}</p>
            ) : (
              reserves.map(({ r, balance }) => (
                <div key={r.id} className="rounded-lg border">
                  <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                    <div className="text-sm">
                      <span className="font-medium">{r.name}</span>
                      {subcommunities.length > 0 && (
                        <Badge variant={r.subcommunityId ? "outline" : "secondary"} className="ml-2">
                          {scopeLabel(r.subcommunityId)}
                        </Badge>
                      )}
                      <span className="text-muted-foreground"> · {t("weg.balance")}: {money(balance, locale, currency)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <ReserveTxDialog reserveId={r.id} />
                      <DeleteButton action={deleteReserve} id={r.id} />
                    </div>
                  </div>
                  {r.transactions.length > 0 && (
                    <div className="divide-y">
                      {r.transactions.map((tx) => (
                        <div key={tx.id} className="flex items-center justify-between px-3 py-1.5 text-sm">
                          <span className="text-muted-foreground">
                            {tx.date.toISOString().slice(0, 10)}
                            {tx.note ? ` · ${tx.note}` : ""}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className={Number(tx.amount) < 0 ? "text-destructive" : ""}>
                              {money(Number(tx.amount), locale, currency)}
                            </span>
                            <DeleteButton action={deleteReserveTx} id={tx.id} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Vermögensbericht */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("weg.assets")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {reserves.map(({ r, yearEndBalance }) => (
              <div key={r.id} className="flex justify-between text-sm">
                <span className="text-muted-foreground">
                  {r.name}
                  {subcommunities.length > 0 && ` (${scopeLabel(r.subcommunityId)})`}
                </span>
                <span>{money(yearEndBalance, locale, currency)}</span>
              </div>
            ))}
            <div className="flex justify-between border-t pt-2 font-semibold">
              <span>{t("weg.assetsTotal")}</span>
              <span>{money(assetsTotal, locale, currency)}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
