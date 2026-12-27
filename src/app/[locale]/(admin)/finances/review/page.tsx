import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft, Receipt } from "lucide-react";
import { requireRole, WRITE_ROLES } from "@/lib/rbac";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { accountOptions } from "@/lib/cost-account";
import { FLAG_DAYS_DEFAULT, shiftDue, todayIso } from "@/lib/flag-due";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { ReviewWorkspace, type WorkItem } from "@/components/review-workspace";
import { invoicesForPayment } from "@/lib/invoice-match";
import { senderMatches } from "@/lib/inbound-import";
import { accountLabel } from "@/lib/cost-account";
import { REVIEW_VIEWS, bankAmount, costPartsOf, reviewDetail, reviewList, reviewViewOf, type CostPart, type ReviewItem, type ReviewView } from "@/server/payment-review";

/** Umsatz-Assistent: links die Umsätze mit Status, rechts der gewählte Umsatz mit seiner Zuordnung. */
export default async function PaymentReviewPage({ searchParams }: { searchParams: Promise<{ view?: string; id?: string }> }) {
  const user = await requireRole(WRITE_ROLES);
  const sp = await searchParams;
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const currency = await getTenantCurrency(user.tenantId);
  const m = (x: number) => money(x, locale, currency);
  const view: ReviewView = (REVIEW_VIEWS as readonly string[]).includes(sp.view ?? "") ? (sp.view as ReviewView) : ((sp.id ? await reviewViewOf(user.tenantId, sp.id) : null) ?? "open");
  const [{ counts, items }, tenant] = await Promise.all([
    reviewList(user.tenantId, view, sp.id),
    prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { flagDays: true } }),
  ]);
  const today = todayIso();
  const dueIso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? "";
  const selected = items.find((i) => i.p.id === sp.id) ?? items[0] ?? null;
  const detail = selected ? await reviewDetail(user.tenantId, selected) : null;
  const [invoiceHits, receipts] = await Promise.all([
    selected ? invoicesForPayment(user.tenantId, selected.p) : [],
    selected ? prisma.document.findMany({ where: { tenantId: user.tenantId, payments: { some: { id: selected.p.id } } }, select: { id: true, name: true } }) : [],
  ]);
  // Belege per Mail: Regel des Absenders der passenden Rechnung → Konto und Objekt als Vorschlag
  const ruleHit = await (async () => {
    const hit = invoiceHits[0];
    if (!hit || !selected || selected.assigned || selected.suggestion?.kind === "rent") return null;
    const mail = await prisma.inboundEmailAttachment.findFirst({ where: { documentId: hit.d.id }, select: { inboundEmail: { select: { fromAddress: true } } } });
    if (!mail) return null;
    const rules = await prisma.inboundRule.findMany({
      where: { tenantId: user.tenantId, accountId: { not: null }, propertyId: { not: null } },
      select: { sender: true, propertyId: true, property: { select: { name: true } }, accountId: true, account: { select: { number: true, name: true } } },
    });
    return rules.find((r) => senderMatches(r.sender, mail.inboundEmail.fromAddress)) ?? null;
  })();
  const fmtDay = (d: Date | null) => (d ? date(d, df) : "");

  const month = (d: Date) => new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  type C = NonNullable<ReviewItem["p"]["charge"]>;
  const chargeText = (c: C) => [`${t(`chargeType.${c.type}`)} ${month(c.period)}`, c.lease?.unit.label].filter(Boolean).join(" · ");
  const accountText = (label: string, type: string | null) => label || (type ? t(`costType.${type}`) : "");
  const person = (x: { firstName: string | null; lastName: string }) => [x.firstName, x.lastName].filter(Boolean).join(" ");

  /** Zeilen der vorhandenen Zuordnung */
  const linesOf = ({ p }: ReviewItem): string[] => {
    const parts = costPartsOf(p);
    return [
      ...(p.charge ? [`${chargeText(p.charge)}: ${m(Number(p.amount))}`] : p.splits.length ? [`${t("review.rest")}: ${m(Number(p.amount))}`] : []),
      ...p.splits.map((s) => `${s.charge ? chargeText(s.charge) : t("review.rest")}: ${m(Number(s.amount))}`),
      ...(parts.length
        ? parts.map((c) => [accountText(c.label, c.costType), c.unit || c.property].join(" · ") + (parts.length > 1 ? `: ${m(c.amount)}` : ""))
        : p.expenseRule ? [t("review.ruleHit", { name: p.expenseRule.name })] : []),
      ...p.measureCosts.map((c) => `${t("review.measure")}: ${c.measure.title}${p.measureCosts.length > 1 || parts.length > 1 ? `: ${m(Number(c.amount))}` : ""}`),
      ...(p.partnerEntry ? [`${t(`partners.type.${p.partnerEntry.type}`)} · ${person(p.partnerEntry.partner.person)}`] : []),
      ...(p.transferAccount ? [`${t("review.transfer")}: ${p.transferAccount.name}`] : []),
    ];
  };
  const partsText = (parts: CostPart[]) => parts.map((c) => accountText(c.label, c.costType)).join(" + ");
  /** Kurztext für die Liste */
  const shortOf = (i: ReviewItem): string => {
    const { p, suggestion: s } = i;
    if (i.assigned || p.reviewedAt) {
      const c = p.charge ?? p.splits.find((x) => x.charge)?.charge;
      if (c) return [t("review.kind.rent"), c.lease?.unit.label, month(c.period)].filter(Boolean).join(" · ");
      const parts = costPartsOf(p);
      return (parts.length > 1 ? partsText(parts) : linesOf(i)[0]) ?? t("review.kind.none");
    }
    if (s?.kind === "rent") return [t("review.kind.rent"), s.label, s.who].filter(Boolean).join(" · ");
    if (s?.kind === "past") return s.target.kind === "cost" ? partsText(s.target.parts) : `${t(`review.kind.${s.target.kind}`)} · ${s.target.label}`;
    return "";
  };

  const list: WorkItem[] = items.map((i) => ({
    id: i.p.id,
    date: date(i.p.date, df),
    amount: `${i.p.direction === "EINGANG" ? "+" : "−"}${m(bankAmount(i.p))}`,
    inbound: i.p.direction === "EINGANG",
    title: i.p.counterparty || i.p.reference || "—",
    text: i.p.counterparty ? (i.p.reference ?? "") : "",
    state: i.p.flaggedAt && !i.p.reviewedAt ? "flagged" : i.state === "open" && i.suggestion ? (i.suggestion.kind === "past" && i.suggestion.was != null ? "deviation" : "suggested") : i.state,
    short: shortOf(i),
    flag: i.p.flaggedAt ? (i.p.flagNote ?? "") : null,
    due: i.p.flaggedAt && i.p.flagDueAt ? date(i.p.flagDueAt, df) : "",
    dueNow: i.p.flagDueAt != null && dueIso(i.p.flagDueAt) <= today,
  }));

  const s = selected?.suggestion ?? null;
  // erwarteter Betrag laut Regel, sonst die Summe der bisherigen Aufteilung, wenn sie nicht mehr aufgeht
  const expected = selected?.p.expectedAmount != null ? Number(selected.p.expectedAmount) : s?.kind === "past" ? s.was : null;
  const amount = selected ? bankAmount(selected.p) : 0;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{t("review.title")}</h1>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" render={<Link href="/finances?tab=payments" />}>
            <ArrowLeft className="size-4" />
            {t("review.back")}
          </Button>
          <Button variant="ghost" size="sm" render={<Link href="/finances?tab=invoices" />} data-testid="review-to-invoices">
            <Receipt className="size-4" />
            {t("finances.tab_invoices")}
          </Button>
        </div>
      </div>
      <ReviewWorkspace
        view={view}
        counts={counts}
        items={list}
        locale={locale}
        currency={currency}
        selected={
          selected && detail
            ? {
                id: selected.p.id,
                inbound: selected.p.direction === "EINGANG",
                amount,
                day: selected.p.date.toISOString().slice(0, 10),
                account: selected.p.account?.name ?? "",
                iban: selected.p.counterpartyIban ?? "",
                counterparty: selected.p.counterparty ?? "",
                reference: selected.p.reference ?? "",
                note: selected.p.note ?? "",
                flag: selected.p.flaggedAt ? date(selected.p.flaggedAt, df) : null,
                flagNote: selected.p.flagNote ?? "",
                flagDue: selected.p.flaggedAt ? dueIso(selected.p.flagDueAt) : shiftDue("", tenant?.flagDays ?? FLAG_DAYS_DEFAULT, today),
                today,
                booked: selected.p.reviewedAt != null,
                contractor: detail.contractor ?? "",
                contract: selected.p.contract,
                assigned: selected.assigned,
                lines: linesOf(selected),
                // schon angehängt und noch als Vorschlag offen (Buchen übernimmt den Leistungszeitraum): nur einmal zeigen
                receipts: receipts.filter((r) => (selected.assigned || selected.p.reviewedAt) || !invoiceHits.some(({ d }) => d.id === r.id)),
                invoices: invoiceHits.filter(({ d }) => !(selected.assigned || selected.p.reviewedAt) || !receipts.some((r) => r.id === d.id)).map(({ d, why }) => ({
                  id: d.id, name: d.name, why,
                  text: [
                    d.invoiceSeller, d.invoiceNo && `Nr. ${d.invoiceNo}`, d.invoiceDue != null && m(Number(d.invoiceDue)),
                    d.invoiceFrom && d.invoiceTo && `${t("invoices.service")} ${fmtDay(d.invoiceFrom)} – ${fmtDay(d.invoiceTo)}`,
                  ].filter(Boolean).join(" · "),
                })),
                deviation: expected != null && selected.p.reviewedAt == null ? { expected: m(expected), pct: expected ? Math.round(((amount - expected) / expected) * 1000) / 10 : null } : null,
                suggestion:
                  s?.kind === "rent" ? { kind: "rent", leaseId: s.leaseId, text: t(`review.why.${s.why}`) }
                  // Regel des Absenders vor früherer Buchung: ausdrücklich so eingerichtet
                  : ruleHit ? {
                    kind: "cost",
                    target: { kind: "cost", parts: [{ propertyId: ruleHit.propertyId!, property: ruleHit.property?.name ?? "", unitId: "", unit: "", account: `acc:${ruleHit.accountId}`, label: ruleHit.account ? accountLabel(ruleHit.account) : "", costType: null, amount }] },
                    text: t("invoices.byRule", { sender: ruleHit.sender }),
                  }
                  : s?.kind === "past" ? { kind: s.target.kind, target: s.target, text: t("review.why.past", { date: date(s.date, df) }) }
                  : null,
                options: {
                  ...detail,
                  accountOptions: accountOptions(detail.accounts, (k) => t(`costType.${k}`), null, detail.types),
                  ...(ruleHit && {
                    suggest: { ...detail.suggest, lines: [{ account: `acc:${ruleHit.accountId}`, place: `p:${ruleHit.propertyId}`, amount, measureId: "" }] },
                  }),
                },
              }
            : null
        }
      />
    </div>
  );
}
