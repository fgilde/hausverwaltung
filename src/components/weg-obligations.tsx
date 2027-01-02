import type { Prisma, WegOwnerObligation } from "@prisma/client";
import { Pencil, Plus } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { CrudDialog } from "@/components/crud-dialog";
import { DeleteButton } from "@/components/delete-button";
import { WegObligationBatch } from "@/components/weg-obligation-batch";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Pager } from "@/components/pager";
import { SelectField, TextField } from "@/components/form-fields";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ColumnTable } from "@/components/table-columns";
import { getDateLocale } from "@/lib/date-locale";
import { intlLocale, money } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { obligationTypes } from "@/lib/weg-obligation";
import { deleteWegObligation, saveWegObligation } from "@/server/actions/weg-obligations";

type Option = { value: string; label: string };
const PAGE_SIZE = 12;

export type ObligationSearchParams = {
  obligationsPage?: string;
  obligationQuery?: string;
  obligationMonth?: string;
  obligationType?: string;
};
const iso = (value: Date) => value.toISOString().slice(0, 10);

async function ObligationDialog({ propertyId, months, owners, entry }: {
  propertyId: string;
  months: Option[];
  owners: Option[];
  entry?: WegOwnerObligation;
}) {
  const t = await getTranslations();
  const title = entry ? t("weg.obligations.edit") : t("weg.obligations.add");
  return (
    <CrudDialog
      title={title}
      action={saveWegObligation}
      trigger={entry ? (
        <Button size="icon" variant="ghost" aria-label={title} title={title}>
          <Pencil className="size-4" />
        </Button>
      ) : (
        <Button size="sm">
          <Plus className="size-4" />
          {title}
        </Button>
      )}
    >
      <input type="hidden" name="propertyId" value={propertyId} />
      {entry ? (
        <>
          <input type="hidden" name="id" value={entry.id} />
          <p className="text-sm text-muted-foreground">{entry.unitLabel} · {entry.ownerName}</p>
        </>
      ) : (
        <SelectField
          name="ownerId"
          label={t("weg.obligations.unitOwner")}
          options={[{ value: "", label: t("weg.obligations.selectOwner") }, ...owners]}
          defaultValue={owners.length === 1 ? owners[0].value : ""}
        />
      )}
      <SelectField name="type" label={t("fields.type")} defaultValue={entry?.type}
        options={obligationTypes.map((type) => ({ value: type, label: t(`weg.obligations.${type}`) }))} />
      <SelectField name="period" label={t("weg.obligations.month")} options={months}
        defaultValue={entry ? iso(entry.period).slice(0, 7) : undefined} />
      <TextField name="dueDate" label={t("weg.obligations.dueDate")} type="date"
        defaultValue={entry ? iso(entry.dueDate) : undefined} />
      <TextField name="amount" label={t("weg.obligations.amount")} type="number" step="0.01"
        defaultValue={entry?.amount.toFixed(2)} />
    </CrudDialog>
  );
}

export async function WegObligations({ tenantId, propertyId, year, owners, canWrite, searchParams }: {
  tenantId: string;
  propertyId: string;
  year: number;
  owners: (Option & { unitId: string; personId: string })[];
  canWrite: boolean;
  searchParams: ObligationSearchParams;
}) {
  const [t, locale, currency] = await Promise.all([getTranslations(), getLocale(), getTenantCurrency(tenantId)]);
  const monthFormat = new Intl.DateTimeFormat(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" });
  const months = Array.from({ length: 12 }, (_, index) => {
    const start = new Date(Date.UTC(year, index, 1));
    return { value: iso(start).slice(0, 7), label: monthFormat.format(start) };
  });
  const query = typeof searchParams.obligationQuery === "string" ? searchParams.obligationQuery.trim() : "";
  const month = months.find((option) => option.value === searchParams.obligationMonth)?.value ?? "";
  const type = obligationTypes.find((value) => value === searchParams.obligationType);
  const filtered = Boolean(query || month || type);
  const yearScope: Prisma.WegOwnerObligationWhereInput = {
    tenantId,
    propertyId,
    property: { management: "WEG" },
    period: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
  };
  const searchMatch = { contains: query, mode: "insensitive" } as const;
  const where: Prisma.WegOwnerObligationWhereInput = {
    ...yearScope,
    ...(month && { period: new Date(`${month}-01T00:00:00Z`) }),
    ...(type && { type }),
    ...(query && { OR: [{ unitLabel: searchMatch }, { ownerName: searchMatch }] }),
  };
  const href = (page?: number) => {
    const params = new URLSearchParams({ propertyId, year: String(year) });
    if (page !== undefined) {
      params.set("obligationsPage", String(page));
      if (query) params.set("obligationQuery", query);
      if (month) params.set("obligationMonth", month);
      if (type) params.set("obligationType", type);
    }
    return `?${params}#owner-obligations`;
  };

  const count = await prisma.wegOwnerObligation.count({ where });
  const requestedPage = Number(searchParams.obligationsPage);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;
  const [dateLocale, entries, existing] = await Promise.all([
    getDateLocale(locale),
    prisma.wegOwnerObligation.findMany({
      where,
      orderBy: [{ unitLabel: "asc" }, { ownerName: "asc" }, { period: "asc" }, { type: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    canWrite && owners.length > 0 ? prisma.wegOwnerObligation.findMany({
      where: yearScope,
      select: { unitId: true, personId: true, period: true, type: true },
    }) : [],
  ]);
  const dueFormat = new Intl.DateTimeFormat(intlLocale(dateLocale === "iso" ? locale : dateLocale), { timeZone: "UTC" });

  return (
    <Card id="owner-obligations" className="scroll-mt-4">
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>{t("weg.obligations.title")}</CardTitle>
        {canWrite && owners.length > 0 && (
          <CardAction className="flex flex-wrap justify-end gap-2">
            <WegObligationBatch propertyId={propertyId} months={months} dateLocale={dateLocale} currency={currency}
              owners={owners.map(({ value, label, unitId, personId }) => ({
                value, label,
                existing: existing.filter((row) => row.unitId === unitId && row.personId === personId)
                  .map((row) => `${iso(row.period).slice(0, 7)}:${row.type}`),
              }))} />
            <ObligationDialog propertyId={propertyId} months={months} owners={owners} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <form action="#owner-obligations" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="year" value={year} />
          <TextField name="obligationQuery" label={t("weg.obligations.searchOwnerUnit")} type="search"
            defaultValue={query} required={false} />
          <SelectField name="obligationMonth" label={t("weg.obligations.month")} defaultValue={month}
            options={[{ value: "", label: t("weg.obligations.allMonths") }, ...months]} />
          <SelectField name="obligationType" label={t("fields.type")} defaultValue={type ?? ""}
            options={[{ value: "", label: t("finances.allTypes") },
              ...obligationTypes.map((value) => ({ value, label: t(`weg.obligations.${value}`) }))]} />
          <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
          {filtered && <a href={href()} className={buttonVariants({ size: "sm", variant: "ghost" })}>
            {t("finances.resetFilters")}
          </a>}
        </form>
        <p className="text-sm text-muted-foreground">{t("weg.obligations.resultCount", { count })}</p>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(filtered ? "weg.obligations.noMatch"
              : canWrite && owners.length === 0 ? "weg.obligations.assignOwnerFirst" : "weg.obligations.empty")}
          </p>
        ) : (
          <ColumnTable name="wegObligations">
<Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("leases.unit")}</TableHead>
                <TableHead col="owner">{t("weg.owners")}</TableHead>
                <TableHead col="month">{t("weg.obligations.month")}</TableHead>
                <TableHead col="type">{t("fields.type")}</TableHead>
                <TableHead col="due">{t("weg.obligations.dueDate")}</TableHead>
                <TableHead col="amount" className="text-right">{t("weg.obligations.amount")}</TableHead>
                {canWrite && <TableHead><span className="sr-only">{t("common.actions")}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="font-medium">{entry.unitLabel}</TableCell>
                  <TableCell col="owner">{entry.ownerName}</TableCell>
                  <TableCell col="month">{monthFormat.format(entry.period)}</TableCell>
                  <TableCell col="type">{t(`weg.obligations.${entry.type}`)}</TableCell>
                  <TableCell col="due">{dateLocale === "iso" ? iso(entry.dueDate) : dueFormat.format(entry.dueDate)}</TableCell>
                  <TableCell col="amount" className="text-right tabular-nums">{money(entry.amount.toString(), locale, currency)}</TableCell>
                  {canWrite && (
                    <TableCell>
                      <div className="flex justify-end">
                        <ObligationDialog propertyId={propertyId} months={months} owners={owners} entry={entry} />
                        <DeleteButton action={deleteWegObligation} id={entry.id} label={t("weg.obligations.delete")} />
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
</ColumnTable>
        )}
        <Pager page={page} pages={pages} href={href} nativeNavigation />
      </CardContent>
    </Card>
  );
}
