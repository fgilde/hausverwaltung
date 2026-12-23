import { ArrowLeft } from "lucide-react";
import { getTranslations, getLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { bankTerms, paymentBalance } from "@/lib/contractor";
import { measureTotal } from "@/lib/unit-file";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ContractorDialog } from "@/components/ticket-dialogs";
import { PhoneLink } from "@/components/phone-link";

/** Handwerker mit Maßnahmen und Bankbuchungen. */
export default async function ContractorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const m = (x: number) => money(x, locale, currency);

  const c = await prisma.contractor.findFirst({ where: { id, tenantId: user.tenantId } });
  if (!c) notFound();
  const terms = bankTerms(c.bankName);
  const byName: Prisma.PaymentWhereInput[] = terms.flatMap((s) => [
    { counterparty: { contains: s, mode: "insensitive" as const } },
    { note: { contains: s, mode: "insensitive" as const } },
    { reference: { contains: s, mode: "insensitive" as const } },
  ]);
  const [measures, payments] = await Promise.all([
    prisma.unitMeasure.findMany({
      where: { tenantId: user.tenantId, contractorId: c.id },
      include: { costs: true, unit: { select: { id: true, label: true } }, property: { select: { id: true, name: true } } },
      orderBy: { startDate: "desc" },
    }),
    prisma.payment.findMany({
      where: {
        tenantId: user.tenantId,
        splits: { none: {} },
        OR: [{ measureCosts: { some: { measure: { contractorId: c.id } } } }, ...byName],
      },
      orderBy: { date: "desc" },
      select: { id: true, date: true, amount: true, direction: true, reference: true, counterparty: true, account: { select: { name: true } } },
    }),
  ]);
  const rows = payments.map((p) => ({ ...p, amount: Number(p.amount) }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" render={<Link href="/tickets" />}>
          <ArrowLeft className="size-4" />
          {t("tickets.contractors")}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
        <Badge variant="outline">{c.trade}</Badge>
        <ContractorDialog contractor={c} />
      </div>
      <Card>
        <CardContent className="grid gap-x-6 gap-y-1 p-4 text-sm sm:grid-cols-[auto_1fr]">
          {c.phone && (
            <>
              <span className="text-muted-foreground">{t("fields.phone")}</span>
              <PhoneLink phone={c.phone} />
            </>
          )}
          {c.email && (
            <>
              <span className="text-muted-foreground">{t("fields.email")}</span>
              <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a>
            </>
          )}
          {c.address && (
            <>
              <span className="text-muted-foreground">{t("contractors.address")}</span>
              <span>{c.address}</span>
            </>
          )}
          {c.website && (
            <>
              <span className="text-muted-foreground">{t("contractors.website")}</span>
              <a href={/^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {c.website}
              </a>
            </>
          )}
          {c.note && (
            <>
              <span className="text-muted-foreground">{t("contractors.note")}</span>
              <span className="whitespace-pre-line">{c.note}</span>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("unitFile.measures")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {measures.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("unitFile.noMeasures")}</p>
          ) : (
            <Table>
              <TableBody>
                {measures.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell className="w-28 tabular-nums">{date(x.startDate, df)}</TableCell>
                    <TableCell>
                      <Link href={x.unit ? `/units/${x.unit.id}` : `/properties/${x.property.id}`} className="hover:underline">
                        {x.title}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{x.unit ? x.unit.label : t("unitFile.house")}</TableCell>
                    <TableCell className="text-right tabular-nums">{m(measureTotal(x))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("contractors.payments")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("contractors.noPayments")}</p>
          ) : (
            <Table data-testid="contractor-payments">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28">{t("fields.date")}</TableHead>
                  <TableHead>{t("ea.text")}</TableHead>
                  <TableHead className="text-right">{t("fields.amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="tabular-nums">{date(p.date, df)}</TableCell>
                    <TableCell className="max-w-[36rem] truncate text-muted-foreground">{p.reference || p.counterparty}</TableCell>
                    <TableCell className="text-right tabular-nums">{m(p.direction === "AUSGANG" ? -p.amount : p.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2}>{t("ea.total")}</TableCell>
                  <TableCell className="text-right tabular-nums" data-testid="contractor-total">{m(-paymentBalance(rows))}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
