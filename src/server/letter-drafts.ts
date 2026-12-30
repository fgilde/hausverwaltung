import "server-only";
import { getLocale } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { dunningLetterBody } from "@/lib/dunning";
import { dunningFor } from "@/server/dunning";
import { wohnungsgeberPdf } from "@/server/wohnungsgeber";
import { MAX_RECIPIENT_LINES } from "@/server/letter-pdf";
import { letterRecipients, senderLines, tenantGreeting } from "@/server/letters";

// Briefe, die HaVeWa selbst zusammenstellt (Mahnung, Wohnungsgeberbestätigung): geteilt von
// Versand und Kostenschätzung, damit beide denselben Brief meinen.

export type BuiltLetter = { personId: string; propertyId: string; recipient: string[]; subject: string; body: string; place: string; date: string };

/** Anschrift eines Kontakts (eigene Anschrift oder Objekt des laufenden Vertrags), Name zuerst. */
export async function postalAddress(tenantId: string, personId: string) {
  return (await letterRecipients(tenantId, [personId]))[0]?.address ?? [];
}

/** Ort/Datum für die Datumszeile, wie im Brief-Dialog vorbelegt. */
export async function placeAndDate(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { address: true } });
  return { place: senderLines(t?.address).city, date: date(new Date(), await getDateLocale(await getLocale())) };
}

/** Mahnung als Brief (#78): Text der zuletzt erstellten Mahnstufe, an den ersten Mieter. */
export async function dunningLetter(tenantId: string, chargeId: string): Promise<BuiltLetter | { error: string }> {
  const res = await dunningFor(tenantId, chargeId);
  if (!res) return { error: "Sollstellung nicht gefunden" };
  if (!res.renter) return { error: "Kein Mieter am Vertrag hinterlegt" };
  const recipient = await postalAddress(tenantId, res.renter.id);
  if (recipient.length < 3) return { error: "Für den Mieter ist keine Anschrift hinterlegt" };
  return {
    personId: res.renter.id, propertyId: res.property.id, recipient: recipient.slice(0, MAX_RECIPIENT_LINES),
    subject: `${res.doc.title} · ${res.property.name} ${res.lease.unit.label}`, body: dunningLetterBody(res.input),
    ...(await placeAndDate(tenantId)),
  };
}

/**
 * Wohnungsgeberbestätigung als Brief (#78): kurzes Anschreiben an die Mieter, die
 * (unterschriebene) Bestätigung als Anlage.
 */
export async function wohnungsgeberLetter(tenantId: string, leaseId: string, opt: Record<string, string>) {
  const res = await wohnungsgeberPdf(tenantId, leaseId, opt);
  if (!res) return { error: "Mietvertrag nicht gefunden" } as const;
  const { lease, property } = res;
  const first = lease.renters[0]?.person;
  if (!first) return { error: "Kein Mieter am Vertrag hinterlegt" } as const;
  const address = await postalAddress(tenantId, first.id);
  if (address.length < 3) return { error: "Für den Mieter ist keine Anschrift hinterlegt" } as const;
  const names = lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ");
  const letter: BuiltLetter = {
    personId: first.id, propertyId: property.id,
    // alle Mieter in der Namenszeile, solange sie ins Anschriftfeld passt
    recipient: [names.length <= 50 ? names : address[0], ...address.slice(1)].slice(0, MAX_RECIPIENT_LINES),
    subject: "Ihre Wohnungsgeberbestätigung",
    body:
      `${await tenantGreeting(tenantId, lease.renters.map((r) => r.person))},\n\nanbei erhalten Sie die Wohnungsgeberbestätigung für Ihre Wohnung ` +
      `${property.street}, ${property.zip} ${property.city} (${lease.unit.label}). ` +
      `Bitte legen Sie sie bei der Anmeldung beim Bürgeramt vor.\n\nMit freundlichen Grüßen\n${property.tenant.name}`,
    ...(await placeAndDate(tenantId)),
  };
  return { letter, res };
}
