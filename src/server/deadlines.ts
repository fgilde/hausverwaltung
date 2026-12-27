import { prisma } from "@/lib/prisma";
import { collectDeadlines, type Deadline } from "@/lib/deadlines";

/** Fristen eines Mandanten im Zeitraum (Kalenderseite und ICS-Abo). Darlehen, Bankzugang und Umsätze nur mit `finance` (Verwaltungsrollen). */
export async function loadDeadlines(tenantId: string, from: Date, to: Date, finance: boolean): Promise<Deadline[]> {
  const range = { gte: from, lte: to };
  const [leases, properties, insurances, tasks, maintenance, contracts, tickets, loans, meters, bankLinks, payments] = await Promise.all([
    prisma.lease.findMany({
      where: { tenantId, OR: [{ endDate: null }, { endDate: { gte: from } }] },
      select: {
        id: true, startDate: true, endDate: true,
        unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
        adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
      },
    }),
    prisma.property.findMany({
      where: { tenantId },
      select: { id: true, name: true, management: true, billingStartMonth: true, buildings: { select: { units: { select: { leases: { select: { startDate: true, endDate: true } } } } } } },
    }),
    prisma.insurance.findMany({ where: { tenantId, endDate: { gte: from, lte: to } }, select: { id: true, insurer: true, endDate: true, property: { select: { name: true } } } }),
    prisma.task.findMany({ where: { tenantId, done: false, dueDate: { gte: from, lte: to } }, select: { id: true, title: true, dueDate: true, done: true } }),
    prisma.maintenanceContract.findMany({ where: { tenantId, nextDue: { gte: from, lte: to } }, select: { id: true, title: true, nextDue: true, property: { select: { name: true } } } }),
    prisma.contract.findMany({ where: { tenantId, active: true, endDate: { gte: from } }, select: { id: true, name: true, endDate: true, noticeMonths: true, property: { select: { name: true } } } }),
    prisma.ticket.findMany({
      where: { tenantId, status: { not: "ERLEDIGT" }, OR: [{ dueDate: range }, { reminderDate: range }, { visitAt: range }] },
      select: { id: true, title: true, dueDate: true, reminderDate: true, visitAt: true },
    }),
    finance ? prisma.loan.findMany({ where: { tenantId, fixedUntil: range }, select: { id: true, lender: true, fixedUntil: true, propertyId: true, property: { select: { name: true } } } }) : [],
    prisma.meter.findMany({
      where: { tenantId, removedAt: null, calibratedUntil: range },
      select: { calibratedUntil: true, property: { select: { id: true, name: true } }, unit: { select: { building: { select: { property: { select: { id: true, name: true } } } } } } },
    }),
    finance ? prisma.bankLink.findMany({ where: { tenantId, consentValidUntil: range }, select: { id: true, aspspName: true, consentValidUntil: true } }) : [],
    finance ? prisma.payment.findMany({ where: { tenantId, splitFromId: null, flaggedAt: { not: null }, flagDueAt: range }, select: { id: true, counterparty: true, reference: true, flagNote: true, flagDueAt: true } }) : [],
  ]);
  return collectDeadlines(
    {
      leases: leases.map((l) => ({
        id: l.id, startDate: l.startDate, endDate: l.endDate, unit: l.unit.label, property: l.unit.building.property.name,
        adjustments: l.adjustments.map((a) => ({ ...a, status: a.status ?? null })),
      })),
      properties: properties.map((p) => ({
        id: p.id, name: p.name, management: p.management, billingStartMonth: p.billingStartMonth,
        leases: p.buildings.flatMap((b) => b.units.flatMap((u) => u.leases)),
      })),
      insurances: insurances.map((i) => ({ id: i.id, insurer: i.insurer, endDate: i.endDate, property: i.property.name })),
      tasks,
      maintenance: maintenance.map((m) => ({ id: m.id, title: m.title, nextDue: m.nextDue, property: m.property.name })),
      contracts: contracts.map((c) => ({ id: c.id, name: c.name, endDate: c.endDate, noticeMonths: c.noticeMonths, property: c.property?.name ?? "" })),
      tickets,
      loans: loans.map((l) => ({ id: l.id, lender: l.lender, fixedUntil: l.fixedUntil, propertyId: l.propertyId, property: l.property.name })),
      meters: meters.flatMap((m) => {
        const p = m.property ?? m.unit?.building.property;
        return p ? [{ propertyId: p.id, property: p.name, calibratedUntil: m.calibratedUntil }] : [];
      }),
      bankLinks: bankLinks.map((b) => ({ id: b.id, bank: b.aspspName, validUntil: b.consentValidUntil })),
      payments: payments.map((p) => ({ id: p.id, title: [p.counterparty || p.reference, p.flagNote].filter(Boolean).join(" · ") || "—", dueAt: p.flagDueAt })),
    },
    from,
    to,
  );
}
