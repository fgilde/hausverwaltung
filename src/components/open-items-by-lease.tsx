import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Currency } from "@/lib/currency";
import { date, money } from "@/lib/format";
import { groupOpenItems, type MonthTotals } from "@/lib/open-items";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpandRow } from "@/components/expand-row";
import { WaiveDialog } from "@/components/waive-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = {
  open: number; status: string; dunLevel: number;
  c: {
    id: string; type: string; period: Date; dueDate: Date; leaseId: string | null; description: string | null;
    lease: { endDate: Date | null; unit: { label: string }; renters: { person: { firstName: string | null; lastName: string } }[] } | null;
  };
};

/** Offene Posten: eine Zeile je Mieter mit Summe, darunter aufklappbar die Monate mit Kaltmiete und Nebenkosten. */
export async function OpenItemsByLease({ rows, small, totals, waived, canWrite, locale, currency, df }: {
  rows: Row[]; /** Posten mit geringem Rest */ small: string[]; /** Soll und Gezahltes je Monat */ totals: MonthTotals; /** Anzahl nicht verfolgter */ waived: number; canWrite: boolean; locale: string; currency: Currency; df: Parameters<typeof date>[1];
}) {
  const t = await getTranslations();
  const m = (n: number) => money(n, locale, currency);
  const month = (key: string) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
  const groups = groupOpenItems(rows.map((r) => ({ ...r, key: r.c.leaseId ?? "", type: r.c.type, month: r.c.period.toISOString().slice(0, 7) })));
  const total = rows.reduce((s, r) => s + r.open, 0);
  const who = (r: Row) => [r.c.lease?.unit.label, r.c.lease?.renters.map((x) => x.person.lastName).join(", ")].filter(Boolean).join(" · ");
  // Auswahl zum Abschließen: vorbelegt ist Überfälliges, sonst alles
  const waive = (list: Row[], name: boolean) => {
    const overdue = list.some((r) => r.status === "OVERDUE");
    return [...list].sort((a, b) => +a.c.period - +b.c.period).map((r) => ({
      id: r.c.id, open: r.open, amount: m(r.open), checked: !overdue || r.status === "OVERDUE",
      label: [name && who(r), month(r.c.period.toISOString().slice(0, 7)), t(`chargeType.${r.c.type}`)].filter(Boolean).join(" · "),
    }));
  };
  // je Monat: was offen ist, darunter gezahlt von erwartet
  const part = (key: string, mo: string, type: string, open: number) => {
    const x = totals[`${key}|${mo}|${type}`];
    if (!x) return "–";
    return (
      <>
        <span className={open > 0 ? "font-medium" : x.paid + 0.004 < x.due ? "text-muted-foreground" : "text-emerald-600 dark:text-emerald-400"}>
          {open > 0 ? t("finances.monthOpen", { amount: m(open) }) : x.paid + 0.004 < x.due ? t("finances.monthWaived", { amount: m(x.due - x.paid) }) : t("finances.statusPAID")}
        </span>
        <span className="block text-xs text-muted-foreground">{t("finances.paidOfDue", { paid: m(x.paid), due: m(x.due) })}</span>
      </>
    );
  };
  const tiny = rows.filter((r) => small.includes(r.c.id));
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-3 text-base">
          {t("finances.openItems")}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">{t("finances.tenantCount", { count: groups.length })} · {m(total)}</span>
        </CardTitle>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {waived > 0 && <Button size="sm" variant="ghost" render={<Link href="/finances?status=WAIVED" />} data-testid="open-waived">{t("finances.waivedCount", { count: waived })}</Button>}
          {canWrite && tiny.length > 0 && <WaiveDialog items={waive(tiny, true)} label={t("finances.waiveSmall", { count: tiny.length })} testId="waive-small" total={{ locale, currency }} />}
          <Button size="sm" variant="outline" render={<Link href="/finances?by=charge" />} data-testid="open-by-charge">{t("finances.byCharge")}</Button>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {groups.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t("finances.noOpenItems")}</p>
        ) : (
          <Table data-testid="open-groups">
            <TableHeader>
              <TableRow>
                <TableHead>{t("review.lease")}</TableHead>
                <TableHead className="w-48 text-right">{t("review.cold")}</TableHead>
                <TableHead className="w-48 text-right">{t("review.nk")}</TableHead>
                <TableHead className="w-32 text-right">{t("finances.open")}</TableHead>
                <TableHead className="w-36" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((g) => {
                const lease = g.items[0].c.lease;
                const who = lease?.renters.map((r) => [r.person.firstName, r.person.lastName].filter(Boolean).join(" ")).join(", ");
                const dun = Math.max(0, ...g.items.map((i) => i.dunLevel));
                const first = g.months[0].month;
                return (
                  <ExpandRow
                    key={g.key || "none"}
                    testId={`open-${g.key || "none"}`}
                    label={
                      <span className="min-w-0">
                        <span className="font-medium">{lease?.unit.label ?? t("common.none")}</span>
                        {who && <span className="text-muted-foreground"> · {who}</span>}
                        <span className="block text-xs text-muted-foreground">
                          {g.each != null ? t("finances.monthsEach", { count: g.months.length, amount: m(g.each) }) : g.months.length === 1 ? month(first) : t("finances.monthsSince", { count: g.months.length, month: month(first) })}
                          {lease?.endDate && lease.endDate < new Date() ? ` · ${t("leases.ended")}` : ""}
                        </span>
                      </span>
                    }
                    cells={
                      <>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{m(g.rent)}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{m(g.nk)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{m(g.sum)}</TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            {dun > 0 && <Badge variant="outline">M{dun}</Badge>}
                            {canWrite && <WaiveDialog icon items={waive(g.items, false)} label={t("finances.waive")} testId={`waive-lease-${g.key || "none"}`} total={{ locale, currency }} />}
                          </div>
                        </TableCell>
                      </>
                    }
                  >
                    {g.months.map((x) => (
                      <TableRow key={x.month} className="bg-muted/30">
                        <TableCell className="pl-10">
                          {month(x.month)}
                          {x.other > 0 && <span className="ml-2 text-xs text-muted-foreground">{t("review.misc")} {m(x.other)}</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums" data-testid={`open-${g.key}-${x.month}-rent`}>{part(g.key, x.month, "MIETE", x.rent)}</TableCell>
                        <TableCell className="text-right tabular-nums" data-testid={`open-${g.key}-${x.month}-nk`}>{part(g.key, x.month, "NEBENKOSTEN", x.nk)}</TableCell>
                        <TableCell className="text-right tabular-nums">{m(x.sum)}</TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                          {g.key && <Button size="sm" variant="ghost" render={<Link href={`/finances?status=UNPAID&lease=${g.key}&year=${x.month.slice(0, 4)}`} />}>{t("finances.byCharge")}</Button>}
                          {canWrite && (
                            <WaiveDialog
                              icon items={waive(g.items.filter((i) => i.month === x.month), false)} label={t("finances.waive")}
                              testId={`waive-month-${g.key}-${x.month}`} total={{ locale, currency }}
                            />
                          )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </ExpandRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
