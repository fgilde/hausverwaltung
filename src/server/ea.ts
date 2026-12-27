import "server-only";
import { prisma } from "@/lib/prisma";
import { accountLabel, numbered } from "@/lib/cost-account";
import { loadCostTypes } from "@/server/cost-types";
import { buildEa, type EaCost, type EaPayment } from "@/lib/ea";

/** Einnahmen-Ausgaben-Übersicht (#202) eines Objekts für ein Kalenderjahr. */
export async function loadEa(
  tenantId: string,
  propertyId: string,
  year: number,
  labels: { type: (t: string) => string; income: (k: string) => string },
) {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year + 1, 0, 1));
  const ofProperty = { OR: [{ lease: { unit: { building: { propertyId } } } }, { areaAllocation: { propertyId } }] };
  const [payments, costs, types] = await Promise.all([
    prisma.payment.findMany({
      where: { tenantId, date: { gte: from, lt: to }, charge: ofProperty },
      select: {
        id: true, date: true, amount: true, direction: true, reference: true, counterparty: true,
        charge: {
          select: {
            type: true,
            lease: { select: { unit: { select: { label: true } }, renters: { select: { person: { select: { firstName: true, lastName: true } } } } } },
          },
        },
      },
    }),
    prisma.costEntry.findMany({
      where: {
        tenantId, propertyId,
        OR: [{ year: { gte: year - 1, lte: year + 1 } }, { payment: { date: { gte: from, lt: to } } }, { bookings: { some: { date: { gte: from, lt: to } } } }],
      },
      select: {
        id: true, year: true, type: true, amount: true, serviceStart: true, note: true,
        payment: { select: { date: true } },
        account: { select: { id: true, number: true, name: true } },
        bookings: { select: { id: true, date: true, amount: true, text: true }, orderBy: { date: "asc" } },
      },
    }),
    loadCostTypes(tenantId),
  ]);
  const typeNo = new Map(types.map((x) => [x.type as string, x.number]));
  const sortNo = (n: number | null | undefined) => String(n ?? 999999999).padStart(9, "0");

  const pay: EaPayment[] = payments.map((p) => {
    const l = p.charge?.lease;
    const who = l
      ? [l.unit.label, l.renters.map((r) => [r.person.firstName, r.person.lastName].filter(Boolean).join(" ")).join(", ")].filter(Boolean).join(" · ")
      : (p.counterparty ?? "");
    return {
      id: p.id, date: p.date, amount: Number(p.amount), direction: p.direction, chargeType: p.charge?.type ?? "",
      text: [who, p.reference].filter(Boolean).join(" · "),
    };
  });
  const cost: EaCost[] = costs.map((c) => ({
    id: c.id, year: c.year, amount: Number(c.amount), paymentDate: c.payment?.date ?? null, serviceStart: c.serviceStart,
    account: c.account ? `acc:${c.account.id}` : `type:${c.type}`,
    accountLabel: c.account ? accountLabel(c.account) : numbered(typeNo.get(c.type), labels.type(c.type)),
    // Standard- und eigene Konten gemeinsam nach Nummer, ohne Nummer zuletzt
    sortKey: c.account ? `${sortNo(c.account.number)}${c.account.name}` : `${sortNo(typeNo.get(c.type))}${labels.type(c.type)}`,
    text: c.note ?? "",
    bookings: c.bookings.map((b) => ({ id: b.id, date: b.date, amount: Number(b.amount), text: b.text })),
  }));
  return buildEa({ year, payments: pay, costs: cost, incomeLabel: labels.income });
}
