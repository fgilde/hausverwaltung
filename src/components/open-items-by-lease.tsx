import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Currency } from "@/lib/currency";
import { date, money } from "@/lib/format";
import { groupOpenItems } from "@/lib/open-items";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpandRow } from "@/components/expand-row";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = {
  open: number; status: string; dunLevel: number;
  c: {
    id: string; type: string; period: Date; dueDate: Date; leaseId: string | null; description: string | null;
    lease: { endDate: Date | null; unit: { label: string }; renters: { person: { firstName: string | null; lastName: string } }[] } | null;
  };
};

/** Offene Posten: eine Zeile je Mieter mit Summe, darunter aufklappbar die Monate mit Kaltmiete und Nebenkosten. */
export async function OpenItemsByLease({ rows, locale, currency, df }: { rows: Row[]; locale: string; currency: Currency; df: Parameters<typeof date>[1] }) {
  const t = await getTranslations();
  const m = (n: number) => money(n, locale, currency);
  const month = (key: string) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
  const groups = groupOpenItems(rows.map((r) => ({ ...r, key: r.c.leaseId ?? "", type: r.c.type, month: r.c.period.toISOString().slice(0, 7) })));
  const total = rows.reduce((s, r) => s + r.open, 0);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-3 text-base">
          {t("finances.openItems")}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">{t("finances.tenantCount", { count: groups.length })} · {m(total)}</span>
        </CardTitle>
        <Button size="sm" variant="outline" render={<Link href="/finances?by=charge" />} data-testid="open-by-charge">{t("finances.byCharge")}</Button>
      </CardHeader>
      <CardContent className="p-0">
        {groups.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">{t("finances.noOpenItems")}</p>
        ) : (
          <Table data-testid="open-groups">
            <TableHeader>
              <TableRow>
                <TableHead>{t("review.lease")}</TableHead>
                <TableHead className="w-32 text-right">{t("review.cold")}</TableHead>
                <TableHead className="w-32 text-right">{t("review.nk")}</TableHead>
                <TableHead className="w-32 text-right">{t("finances.open")}</TableHead>
                <TableHead className="w-28" />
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
                        <TableCell className="text-right tabular-nums text-muted-foreground">{g.rent ? m(g.rent) : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{g.nk ? m(g.nk) : "–"}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{m(g.sum)}</TableCell>
                        <TableCell className="text-right">{dun > 0 && <Badge variant="outline">M{dun}</Badge>}</TableCell>
                      </>
                    }
                  >
                    {g.months.map((x) => (
                      <TableRow key={x.month} className="bg-muted/30">
                        <TableCell className="pl-10">
                          {month(x.month)}
                          {x.other > 0 && <span className="ml-2 text-xs text-muted-foreground">{t("review.misc")} {m(x.other)}</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{x.rent ? m(x.rent) : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums">{x.nk ? m(x.nk) : "–"}</TableCell>
                        <TableCell className="text-right tabular-nums">{m(x.sum)}</TableCell>
                        <TableCell className="text-right">
                          {g.key && <Button size="sm" variant="ghost" render={<Link href={`/finances?status=UNPAID&lease=${g.key}&year=${x.month.slice(0, 4)}`} />}>{t("finances.byCharge")}</Button>}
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
