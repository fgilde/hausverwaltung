import "server-only";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { arrears, dunningDocument, dunningLetterBody, lastNotice } from "@/lib/dunning";
import { buildLetterPdf, letterRecipients, paymentAccount, senderLines, tenantContact, tenantGreeting } from "@/server/letters";

/** Eine einzelne Sollstellung oder alles Überfällige eines Mietvertrags in einem Schreiben. */
export type DunningTarget = { chargeId: string } | { leaseId: string };

export const dunningTarget = (fd: FormData): DunningTarget =>
  fd.get("leaseId") ? { leaseId: String(fd.get("leaseId")) } : { chargeId: String(fd.get("chargeId") ?? "") };

/** Überfällige Sollstellungen eines Vertrags samt Mahnstand. */
export async function leaseArrears(tenantId: string, leaseId: string) {
  const charges = await prisma.charge.findMany({
    where: { tenantId, leaseId },
    include: { payments: { select: { amount: true } }, dunnings: true },
  });
  return arrears(charges.map((c) => ({
    id: c.id, dueDate: c.dueDate, amount: Number(c.amount), paid: c.payments.reduce((a, p) => a + Number(p.amount), 0),
    dunnings: c.dunnings.map((d) => ({ level: d.level, date: d.date, fee: Number(d.fee) })),
  })), new Date());
}

/**
 * Mahnung / Zahlungserinnerung (zuletzt erstellte Stufe):
 * Text + PDF, geteilt von PDF-Route, E-Mail- und Briefversand (#78).
 * null, wenn die Sollstellung nicht zum Mandanten gehört oder keinen Vertrag hat.
 */
export async function dunningFor(tenantId: string, target: DunningTarget) {
  const due = "leaseId" in target ? await leaseArrears(tenantId, target.leaseId) : null;
  const letter = due && lastNotice(due.items, due.last);
  const chargeId = "chargeId" in target ? target.chargeId : letter?.items[0].id;
  if (!chargeId) return null;
  const charge = await prisma.charge.findFirst({
    where: { id: chargeId, tenantId },
    include: {
      payments: { select: { amount: true } },
      dunnings: { orderBy: { level: "desc" }, take: 1 },
      lease: {
        include: {
          unit: { include: { building: { include: { property: { include: { tenant: true } } } } } },
          renters: { include: { person: true } },
        },
      },
    },
  });
  if (!charge?.lease) return null;
  const lease = charge.lease;
  const paid = charge.payments.reduce((a, p) => a + Number(p.amount), 0);
  const dun = charge.dunnings[0];
  const fee = letter ? letter.fee : dun ? Number(dun.fee) : 0;
  const open = letter ? letter.items.reduce((s, i) => s + i.open, 0) : Number(charge.amount) - paid;
  const typeLabel = await getTranslations({ locale: "de", namespace: "chargeType" });
  const details = letter ? await prisma.charge.findMany({ where: { id: { in: letter.items.map((i) => i.id) } }, select: { id: true, type: true, period: true } }) : [];
  const property = lease.unit.building.property;
  const renter = lease.renters[0]?.person ?? null;
  const account = await paymentAccount(tenantId);
  const input = {
    level: letter ? letter.level : (dun?.level ?? 1),
    propertyName: property.name,
    unitLabel: lease.unit.label,
    renterName: renter ? `${renter.firstName} ${renter.lastName}`.trim() : "",
    greeting: await tenantGreeting(tenantId, lease.renters.map((r) => r.person)),
    tenantName: property.tenant.name,
    currency: property.tenant.currency,
    tenantContact: tenantContact(property.tenant),
    // Mahnungen sind deutschsprachig, daher das deutsche Label der Kostenart
    chargeTypeLabel: typeLabel(charge.type),
    period: charge.period,
    dueDate: charge.dueDate,
    open,
    fee,
    iban: account?.iban,
    holder: account ? property.tenant.name : null,
    items: letter?.items.map((i) => {
      const c = details.find((d) => d.id === i.id)!;
      return { chargeTypeLabel: typeLabel(c.type), period: c.period, dueDate: i.dueDate, open: i.open };
    }),
  };
  const doc = dunningDocument(input);
  // DIN-5008-Brief (#128): Briefkopf, Anschrift des Mieters, Ort/Datum, Bankverbindung im Text
  const pdf = async () => {
    const names = lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(" und ");
    const address = renter ? ((await letterRecipients(tenantId, [renter.id]))[0]?.address ?? []) : [];
    return buildLetterPdf(tenantId, {
      recipient: [names || input.renterName, ...address.slice(1)],
      subject: `${doc.title} · ${property.name} ${lease.unit.label}`,
      body: dunningLetterBody({ ...input, renterName: names || input.renterName }),
      place: senderLines(property.tenant.address).city || property.city,
      date: new Date().toLocaleDateString("de-DE"),
    });
  };
  return { charge, lease, property, renter, input, doc, total: open + fee, pdf };
}
