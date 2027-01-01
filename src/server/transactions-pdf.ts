import "server-only";
import { getTranslations } from "next-intl/server";
import { parseSort } from "@/lib/data-table";
import { getDateLocale } from "@/lib/date-locale";
import { date, money } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { paymentOrder, summarizeTransactions, txnWhere, type TxnFilter } from "@/lib/transactions";
import { openReport } from "@/server/report-pdf";

/** Kontobewegungen als PDF: Filter und Sortierung wie in der Oberfläche, aber alle Treffer. */
export async function transactionsPdf(tenantId: string, q: TxnFilter & { sort?: string }, locale: string) {
  const [t, df, currency, tenant, account, payments] = await Promise.all([
    getTranslations({ locale }), getDateLocale(locale), getTenantCurrency(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    q.acc ? prisma.account.findFirst({ where: { id: q.acc, tenantId }, select: { name: true } }) : null,
    prisma.payment.findMany({
      where: { tenantId, ...txnWhere(q) },
      include: {
        account: { select: { name: true } },
        charge: { select: { type: true, period: true, lease: { select: { unit: { select: { label: true } }, renters: { select: { person: { select: { firstName: true, lastName: true } } } } } } } },
        documents: { select: { name: true } },
        partnerEntry: { select: { type: true, partner: { select: { person: { select: { firstName: true, lastName: true } } } } } },
      },
      orderBy: paymentOrder(parseSort(q.sort)),
    }),
  ]);
  const m = (n: number) => money(n, locale, currency, true);
  const day = (v: string | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? date(new Date(`${v}T00:00:00Z`), df) : "");
  const month = new Intl.DateTimeFormat(locale, { month: "2-digit", year: "numeric", timeZone: "UTC" });
  const person = (p: { firstName: string | null; lastName: string }) => [p.firstName, p.lastName].filter(Boolean).join(" ");
  const sum = summarizeTransactions(payments.map((p) => ({ direction: p.direction, amount: Number(p.amount) })));
  const range = day(q.from) || day(q.to) ? `${day(q.from)} – ${day(q.to)}`.trim() : t("finances.pdfAll");
  const filters = [
    account?.name,
    q.dir === "EINGANG" ? t("finances.transIn") : q.dir === "AUSGANG" ? t("finances.transOut") : "",
    q.q?.trim() && `„${q.q.trim()}“`,
    q.month && `${t("finances.forMonth")} ${q.month.slice(5)}/${q.month.slice(0, 4)}`,
    (q.min || q.max) && `${t("fields.amount")} ${[q.min && `≥ ${q.min}`, q.max && `≤ ${q.max}`].filter(Boolean).join(", ")}`,
    q.flag === "1" && t("review.view.flagged"),
  ].filter(Boolean).join(" · ");

  const title = t("finances.transactions");
  const { pairs, table, finish, width, doc } = openReport({ title, manager: tenant?.name ?? "", landscape: true, page: (n, of) => t("unitDossier.page", { n, of }) });
  pairs([
    [t("finances.pdfPeriod"), range],
    ...(filters ? ([[t("finances.pdfFilter"), filters]] as [string, string][]) : []),
    [t("finances.transIn"), m(sum.inTotal)],
    [t("finances.transOut"), m(sum.outTotal)],
    [t("finances.transNet"), m(sum.net)],
    [t("finances.pdfCount"), String(sum.count)],
    [t("finances.pdfCreated"), date(new Date(), df)],
  ]);
  doc.moveDown(0.8);
  const documents = payments.some((p) => p.documents.length) ? 45 : 0;
  table(
    [{ w: 21 }, { w: 40 }, { w: 60 }, { w: width - 21 - 40 - 60 - documents - 27 }, ...(documents ? [{ w: documents }] : []), { w: 27, align: "right" }],
    [t("fields.date"), t("finances.account"), t("finances.counterparty"), t("finances.reference"), ...(documents ? [t("documents.title")] : []), t("fields.amount")],
    payments.map((p) => [
      date(p.date, df),
      p.account?.name ?? "",
      // manuell erfasst ohne Gegenseite: Mieter der Sollstellung, wie in der Liste
      [
        p.counterparty || p.charge?.lease?.renters.map((r) => person(r.person)).join(", ") || "–",
        p.charge?.lease && `${t("leases.unit")} ${p.charge.lease.unit.label}`,
        p.counterpartyIban,
      ].filter(Boolean).join("\n"),
      // Zuordnung dazu, sonst sind Teilbeträge einer aufgeteilten Buchung nicht zu unterscheiden
      [
        p.reference,
        p.charge && `${t(`chargeType.${p.charge.type}`)} ${month.format(p.charge.period)}`,
        p.partnerEntry && `${t(`partners.type.${p.partnerEntry.type}`)} · ${person(p.partnerEntry.partner.person)}`,
        p.note,
      ].filter((x, i, a) => x && a.indexOf(x) === i).join("\n"),
      ...(documents ? [p.documents.map((d) => d.name).join("\n")] : []),
      m(p.direction === "AUSGANG" ? -Number(p.amount) : Number(p.amount)),
    ]),
  );
  return { pdf: await finish(), filename: `${[title, q.from, q.to].filter(Boolean).join(" ")}.pdf` };
}
