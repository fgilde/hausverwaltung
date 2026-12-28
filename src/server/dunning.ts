import "server-only";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { dunningDocument, dunningLetterBody } from "@/lib/dunning";
import { buildLetterPdf, letterRecipients, paymentAccount, senderLines, tenantContact, tenantGreeting } from "@/server/letters";

/**
 * Mahnung / Zahlungserinnerung zu einer Sollstellung (zuletzt erstellte Stufe):
 * Text + PDF, geteilt von PDF-Route, E-Mail- und Briefversand (#78).
 * null, wenn die Sollstellung nicht zum Mandanten gehört oder keinen Vertrag hat.
 */
export async function dunningFor(tenantId: string, chargeId: string) {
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
  const open = Number(charge.amount) - paid;
  const dun = charge.dunnings[0];
  const fee = dun ? Number(dun.fee) : 0;
  const property = lease.unit.building.property;
  const renter = lease.renters[0]?.person ?? null;
  const account = await paymentAccount(tenantId, property.id);
  const input = {
    level: dun?.level ?? 1,
    propertyName: property.name,
    unitLabel: lease.unit.label,
    renterName: renter ? `${renter.firstName} ${renter.lastName}`.trim() : "",
    greeting: await tenantGreeting(tenantId, lease.renters.map((r) => r.person)),
    tenantName: property.tenant.name,
    currency: property.tenant.currency,
    tenantContact: tenantContact(property.tenant),
    // Mahnungen sind deutschsprachig, daher das deutsche Label der Kostenart
    chargeTypeLabel: (await getTranslations({ locale: "de", namespace: "chargeType" }))(charge.type),
    period: charge.period,
    dueDate: charge.dueDate,
    open,
    fee,
    iban: account?.iban,
    holder: account ? (account.holder || property.tenant.name) : null,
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
