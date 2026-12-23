import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft, CheckCheck } from "lucide-react";
import { requireRole, WRITE_ROLES } from "@/lib/rbac";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { autoAssignedList } from "@/server/payment-review";
import { confirmAutoAssigned } from "@/server/actions/payment-review";

/** Automatisch übernommene Bankumsätze: ansehen und bestätigen (einzeln oder alle). */
export default async function AutoAssignedPage() {
  const user = await requireRole(WRITE_ROLES);
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const rows = await autoAssignedList(user.tenantId);
  const m = (x: number) => money(x, locale, currency);
  const period = (d: Date) => date(d, df).slice(3);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{t("review.autoTitle")}</h1>
        <div className="flex items-center gap-2">
          <Badge variant="secondary" data-testid="auto-count">{rows.length}</Badge>
          <Button variant="ghost" size="sm" render={<Link href="/finances/review" />}>
            <ArrowLeft className="size-4" />
            {t("review.title")}
          </Button>
        </div>
      </div>
      <Card>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground" data-testid="auto-empty">{t("review.autoEmpty")}</p>
          ) : (
            <form action={confirmAutoAssigned}>
              <Table data-testid="auto-table">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>{t("fields.date")}</TableHead>
                    <TableHead>{t("review.counterparty")}</TableHead>
                    <TableHead>{t("review.assignedTo")}</TableHead>
                    <TableHead className="text-right">{t("fields.amount")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => {
                    const total = Number(p.amount) + p.splits.reduce((s, x) => s + Number(x.amount), 0);
                    const target = p.charge
                      ? `${t(`chargeType.${p.charge.type}`)} ${period(p.charge.period)}${p.charge.lease ? ` · ${p.charge.lease.unit.label}` : ""}${p.splits.length ? ` +${p.splits.length}` : ""}`
                      : p.costEntry
                        ? `${p.costEntry.account ? `${p.costEntry.account.number ?? ""} ${p.costEntry.account.name}`.trim() : t(`costType.${p.costEntry.type}`)} · ${p.costEntry.property.name}`
                        : p.expenseRule
                          ? t("review.ruleHit", { name: p.expenseRule.name })
                          : "—";
                    return (
                      <TableRow key={p.id} data-testid={`auto-row-${p.id}`}>
                        <TableCell>
                          <input type="checkbox" name="id" value={p.id} className="size-4" aria-label={t("review.ok")} />
                        </TableCell>
                        <TableCell className="tabular-nums">{date(p.date, df)}</TableCell>
                        <TableCell>
                          {p.counterparty || "—"}
                          {p.reference && <span className="block max-w-96 truncate text-xs text-muted-foreground">{p.reference}</span>}
                        </TableCell>
                        <TableCell>
                          {target}
                          {p.contract && <span className="block text-xs text-muted-foreground">{p.contract.name}</span>}
                        </TableCell>
                        <TableCell className={`text-right tabular-nums ${p.direction === "EINGANG" ? "text-emerald-600" : "text-red-600"}`}>
                          {p.direction === "EINGANG" ? "+" : "−"}{m(total)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex flex-wrap gap-2 border-t p-3">
                <Button type="submit" size="sm" variant="outline" data-testid="auto-confirm-selected">
                  {t("review.confirmSelected")}
                </Button>
                <Button type="submit" size="sm" name="all" value="1" data-testid="auto-confirm-all">
                  <CheckCheck className="size-4" />
                  {t("review.confirmAll", { count: rows.length })}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
