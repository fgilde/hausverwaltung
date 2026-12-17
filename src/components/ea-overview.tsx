import { getTranslations } from "next-intl/server";
import { Download, X } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { money, date } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadEa } from "@/server/ea";
import type { EaSum } from "@/lib/ea";

const selectCls =
  "h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

/** Einnahmen-Ausgaben-Übersicht (#202) je Objekt und Jahr. */
export async function EaTab({
  tenantId,
  propertyId,
  year: yearParam,
  group,
  locale,
  currency,
  df,
}: {
  tenantId: string;
  propertyId?: string;
  year?: string;
  /** Gruppe für die Details: „in:<Art>“, „acc:<id>“ oder „type:<TYP>“ */
  group?: string;
  locale: string;
  currency: string;
  df: string;
}) {
  const t = await getTranslations();
  const properties = await prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const now = new Date().getUTCFullYear();
  const year = Number(yearParam) || now;
  const prop = properties.find((p) => p.id === propertyId) ?? properties[0];
  const m = (x: number) => money(x, locale, currency);
  const years = Array.from({ length: 6 }, (_, i) => now - i);

  const filter = (
    <form className="flex flex-wrap items-center gap-2" method="get">
      <input type="hidden" name="tab" value="ea" />
      {group && <input type="hidden" name="g" value={group} />}
      <select name="prop" defaultValue={prop?.id} className={selectCls} aria-label={t("ea.property")}>
        {properties.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <select name="y" defaultValue={String(year)} className={selectCls} aria-label={t("ea.year")}>
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <Button size="sm" variant="outline" type="submit">
        {t("ea.show")}
      </Button>
      {prop && (
        <Button size="sm" variant="outline" render={<a href={`/api/export/ea?propertyId=${prop.id}&year=${year}`} />}>
          <Download className="size-4" />
          CSV
        </Button>
      )}
    </form>
  );
  if (!prop) return <Card><CardContent className="p-6 text-sm text-muted-foreground">{t("ea.empty")}</CardContent></Card>;

  const ea = await loadEa(tenantId, prop.id, year, { type: (k) => t(`costType.${k}`), income: (k) => t(`ea.kind.${k}`) });
  const selected = group ? [...ea.income, ...ea.expenses].find((s) => s.group === group) ?? { group, label: "" } : null;
  const journal = group ? ea.rows.filter((r) => r.group === group) : ea.rows;
  const base = `?tab=ea&prop=${prop.id}&y=${year}`;
  const groupHref = (g: string) => `${base}&g=${encodeURIComponent(g)}#ea-journal`;
  const sumRows = (rows: EaSum[]) =>
    rows.map((s) => (
      <TableRow key={s.group} className={s.group === group ? "bg-muted" : ""}>
        <TableCell>
          <a href={groupHref(s.group)} className="hover:underline" data-testid={`ea-group-${s.group}`}>
            {s.label}
          </a>
        </TableCell>
        <TableCell className="text-right tabular-nums text-muted-foreground">{s.count}</TableCell>
        <TableCell className="text-right tabular-nums">{m(s.amount)}</TableCell>
      </TableRow>
    ));

  return (
    <div className="space-y-4">
      {filter}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("ea.income")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableBody>{sumRows(ea.income)}</TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2}>{t("ea.total")}</TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="ea-income">{m(ea.incomeTotal)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("ea.expense")}</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableBody>{sumRows(ea.expenses)}</TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2}>{t("ea.total")}</TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="ea-expense">{m(ea.expenseTotal)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>
      </div>
      <p className="text-right text-base font-semibold" data-testid="ea-result">
        {t("ea.result")}: {m(ea.result)}
      </p>
      <Card id="ea-journal">
        <CardHeader className="flex flex-row items-center gap-2 space-y-0">
          <CardTitle className="text-base">
            {t("ea.journal")}
            {selected?.label && ` – ${selected.label}`}
          </CardTitle>
          {group && (
            <Button size="icon-sm" variant="ghost" aria-label={t("ea.allGroups")} data-testid="ea-group-reset" render={<a href={`${base}#ea-journal`} />}>
              <X className="size-4" />
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {journal.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("ea.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28">{t("ea.date")}</TableHead>
                  <TableHead>{t("ea.account")}</TableHead>
                  <TableHead>{t("ea.text")}</TableHead>
                  <TableHead className="text-right">{t("ea.in")}</TableHead>
                  <TableHead className="text-right">{t("ea.out")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {journal.map((r) => (
                  <TableRow key={`${r.kind}${r.id}`}>
                    <TableCell className="tabular-nums">{date(r.date, df)}</TableCell>
                    <TableCell>{r.groupLabel}</TableCell>
                    <TableCell className="max-w-96 truncate text-muted-foreground">{r.text}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.kind === "IN" ? m(r.amount) : ""}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.kind === "OUT" ? m(r.amount) : ""}</TableCell>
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
