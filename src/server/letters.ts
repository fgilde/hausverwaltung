import "server-only";
import type { LetterStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import { readFile, saveFile } from "@/lib/storage";
import { deleteDocumentStorage } from "@/lib/document-file";
import { letterPdfName } from "@/lib/letter-draft";
import { isRegistered } from "@/lib/letter-proof";
import { fetchPingenDelivery } from "@/server/letter-proof";
import { mergeLetterPdf } from "@/lib/pdf-merge";
import { toPdfA1b } from "@/server/pdfa";
import { pingenSend, pingenLetter, mapPingenStatus, type PingenConfig, type PingenOptions } from "@/lib/adapters/pingen";
import { epostSend, epostStatus, mapEpostStatus, splitAddress, type EpostConfig, type EpostOptions } from "@/lib/adapters/epost";
import { letterPdf, MAX_RECIPIENT_LINES } from "@/server/letter-pdf";
import { renderTemplate, templateContext } from "@/lib/template";
import { escapeHtml } from "@/lib/mail-html";
import { greeting, missingSalutation, parseGreetingStyle, type GreetingPerson, type GreetingStyle } from "@/lib/greeting";

// Briefe (#58): PDF erzeugen und über den gewählten Anbieter versenden.

export type LetterProvider = "PINGEN" | "EPOST";
export type LetterOptions = PingenOptions & EpostOptions;

const PROVIDER_SELECT = {
  pingenClientId: true, pingenClientSecretEnc: true, pingenOrgId: true, pingenStaging: true,
  epostVendorId: true, epostEkp: true, epostPasswordEnc: true, epostSecretEnc: true, epostTest: true,
} as const;

/** Zugangsdaten der eingerichteten Anbieter (entschlüsselt). */
export async function letterProviders(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: PROVIDER_SELECT });
  const pingen: PingenConfig | null =
    t?.pingenClientId && t.pingenClientSecretEnc
      ? { clientId: t.pingenClientId, clientSecret: decryptSecret(t.pingenClientSecretEnc), orgId: t.pingenOrgId, staging: t.pingenStaging }
      : null;
  const epost: EpostConfig | null =
    t?.epostVendorId && t.epostEkp && t.epostPasswordEnc && t.epostSecretEnc
      ? { vendorId: t.epostVendorId, ekp: t.epostEkp, password: decryptSecret(t.epostPasswordEnc), secret: decryptSecret(t.epostSecretEnc), test: t.epostTest }
      : null;
  return { pingen, epost };
}

/** Welche Anbieter eingerichtet sind (ohne Secrets zu entschlüsseln), inkl. Testmodus. */
export async function configuredProviders(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: PROVIDER_SELECT });
  const list: { id: LetterProvider; test: boolean }[] = [];
  if (t?.pingenClientId && t.pingenClientSecretEnc) list.push({ id: "PINGEN", test: t.pingenStaging });
  if (t?.epostVendorId && t.epostEkp && t.epostPasswordEnc && t.epostSecretEnc) list.push({ id: "EPOST", test: t.epostTest });
  return list;
}

/** Anschrift der Verwaltung ("Straße 1, 12345 Ort" oder zeilenweise) → Zeilen + Ort. */
export function senderLines(address: string | null | undefined) {
  const lines = (address ?? "").split(/\r?\n|,\s*/).map((l) => l.trim()).filter(Boolean);
  const city = lines.map((l) => /^\d{4,5}\s+(.+)$/.exec(l)?.[1]).find(Boolean) ?? "";
  return { lines, city };
}

/** Telefon (#76) und E-Mail der Verwaltung für Briefkopf und erzeugte Dokumente.
 *  E-Mail: Kontaktadresse des Mandanten, ohne Angabe die SMTP-Absenderadresse. */
export function tenantContact(t: { phone?: string | null; email?: string | null; smtpFrom?: string | null } | null | undefined) {
  return [t?.phone ? `Tel. ${t.phone}` : "", t?.email || t?.smtpFrom || ""].filter(Boolean);
}

/** Bankverbindung für Zahlungsaufforderungen (Mahnung #128, Abrechnung #122): erstes Bankkonto mit IBAN.
 *  ponytail: ein Konto je Mandant; Konto je Objekt bei Bedarf am Objekt hinterlegen. */
export async function paymentAccount(tenantId: string) {
  return prisma.account.findFirst({
    where: { tenantId, type: "BANK", iban: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { name: true, iban: true },
  });
}

/**
 * Vorlagen-Platzhalter für eine Person füllen (#130): Betreff als Text, Body als HTML (Werte maskiert).
 * Vertrag: aktueller bzw. letzter als Mieter, sonst die erste Eigentumseinheit.
 */
export async function fillPersonPlaceholders(
  tenantId: string,
  personId: string | null,
  subject: string,
  body: string,
  /** Begrüßung (#170): alle Empfänger des Briefs (z. B. Mieter eines Vertrags), Form je Brief statt Mandanten-Standard */
  opts: { personIds?: string[]; style?: GreetingStyle | null; custom?: string | null } = {},
) {
  if (!personId) return { subject, body, greeting: "" };
  const person = await prisma.person.findFirst({
    where: { id: personId, tenantId },
    select: {
      firstName: true, lastName: true, salutation: true, tenant: { select: { currency: true, greetingStyle: true, greetingCustom: true } },
      renters: {
        select: { lease: { select: { rentCold: true, startDate: true, unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } } } } },
        orderBy: { lease: { startDate: "desc" } },
        take: 1,
      },
      owners: { select: { unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } } }, take: 1 },
    },
  });
  if (!person) return { subject, body, greeting: "" };
  const lease = person.renters[0]?.lease;
  const unit = lease?.unit ?? person.owners[0]?.unit;
  // weitere Empfänger desselben Briefs, Reihenfolge wie übergeben
  const others = (opts.personIds ?? []).filter((id) => id !== personId);
  const more = others.length
    ? await prisma.person.findMany({ where: { id: { in: others }, tenantId }, select: { id: true, firstName: true, lastName: true, salutation: true } })
    : [];
  const all = [person, ...others.map((id) => more.find((m) => m.id === id)).filter((m) => m !== undefined)];
  const greet = greeting(all, {
    style: opts.style ?? parseGreetingStyle(person.tenant.greetingStyle),
    custom: opts.style ? opts.custom : person.tenant.greetingCustom,
  });
  const ctx = templateContext({
    person, greeting: greet, date: new Date(), currency: person.tenant.currency,
    lease: unit ? { unitLabel: unit.label, propertyName: unit.building.property.name, rentCold: lease ? Number(lease.rentCold) : null } : null,
  });
  const html = Object.fromEntries(Object.entries(ctx).map(([k, v]) => [k, escapeHtml(v)]));
  return { subject: renderTemplate(subject, ctx), body: renderTemplate(body, html), greeting: greet };
}

/**
 * Begrüßung für feste Texte (Mahnung, Mieterhöhung, Wohnungsgeberbestätigung) in der Form des
 * Mandanten (#170): mit Anrede „Frau/Herr Nachname“, sonst Vor- und Nachname.
 */
export async function tenantGreeting(tenantId: string, persons: GreetingPerson[]): Promise<string> {
  if (persons.length === 0) return "Guten Tag";
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { greetingStyle: true, greetingCustom: true } });
  return greeting(persons, { style: parseGreetingStyle(t?.greetingStyle), custom: t?.greetingCustom });
}

/**
 * Begrüßung für den Brief-Dialog (#170): Beispiel für den ersten Brief und alle Empfänger ohne
 * Anrede, falls die gewählte Form sie braucht (sonst stünde dort still der Rückfall).
 * Serienbrief: alle Briefe des Objekts; Einzelbrief: die gewählte Person.
 */
export async function greetingPreview(
  tenantId: string,
  sel: { personId?: string | null; propertyId?: string | null; audience?: "MIETER" | "EIGENTUEMER" | null },
  opts: { style?: GreetingStyle | null; custom?: string | null },
) {
  const groups = sel.audience && sel.propertyId
    ? (await serialLetterRecipients(tenantId, sel.propertyId, sel.audience)).letters.map((l) => l.personIds)
    : sel.personId ? [[sel.personId]] : [];
  const ids = [...new Set(groups.flat())];
  if (ids.length === 0) return { sample: "", letters: 0, missing: [] as string[] };
  const [persons, tenant] = await Promise.all([
    prisma.person.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, firstName: true, lastName: true, salutation: true } }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { greetingStyle: true, greetingCustom: true } }),
  ]);
  // wie fillPersonPlaceholders: Form je Brief, sonst Mandanten-Standard
  const o = { style: opts.style ?? parseGreetingStyle(tenant?.greetingStyle), custom: opts.style ? opts.custom : tenant?.greetingCustom };
  const byId = new Map(persons.map((p) => [p.id, p]));
  const first = groups[0].map((id) => byId.get(id)).filter((p) => p !== undefined);
  return {
    sample: greeting(first, o),
    letters: groups.length,
    missing: missingSalutation(ids.map((id) => byId.get(id)).filter((p) => p !== undefined), o).map((p) => `${p.firstName} ${p.lastName}`.trim()),
  };
}

/** Begrüßung als ersten Absatz vor den Brieftext setzen (#170). */
export function withGreeting(body: string, greet: string): string {
  return greet ? `<p>${escapeHtml(greet)},</p>${body}` : body;
}

/** Begrüßungs-Einstellungen aus dem Brief-Dialog: automatisch einfügen, Form für diesen Brief. */
export function greetingFromForm(fd: FormData) {
  const style = String(fd.get("greetingStyle") ?? "");
  return {
    auto: fd.get("autoGreeting") === "on",
    style: style ? parseGreetingStyle(style) : null,
    custom: String(fd.get("greetingCustom") ?? "").trim() || null,
  };
}

export type LetterDraft = { recipient: string[]; subject: string; body: string; place: string; date: string };

export async function buildLetterPdf(tenantId: string, d: LetterDraft) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, address: true, phone: true, email: true, smtpFrom: true, letterFooter: true, letterHideSender: true } });
  const { lines } = senderLines(t?.address);
  return letterPdf({
    sender: { name: t?.name ?? "", lines: [...lines, ...tenantContact(t)], footer: t?.letterFooter, hideHead: t?.letterHideSender },
    recipient: d.recipient.slice(0, MAX_RECIPIENT_LINES),
    place: d.place,
    date: d.date,
    subject: d.subject,
    body: d.body,
  });
}

/** Gespeicherten Brief beim Anbieter einreichen; aktualisiert Status/ID am Brief. */
/** PDF-Dokumente des Mandanten, die als Anlage taugen (#66); fremde/Nicht-PDF-IDs fallen raus. */
export async function letterAttachmentDocs(tenantId: string, ids: string[]) {
  if (ids.length === 0) return [];
  const docs = await prisma.document.findMany({
    where: { tenantId, id: { in: ids }, mime: "application/pdf" },
    select: { id: true, storageKey: true },
  });
  return ids.map((id) => docs.find((d) => d.id === id)).filter((d) => d !== undefined); // Reihenfolge der Auswahl
}

/** Brief-PDF plus Anlagen zu einem Versand-PDF. */
export async function withAttachments(letterPdf: Buffer, attachments: { storageKey: string }[], duplex?: boolean) {
  if (attachments.length === 0) return letterPdf;
  try {
    return await mergeLetterPdf(letterPdf, await Promise.all(attachments.map((a) => readFile(a.storageKey))), duplex);
  } catch (e) {
    throw new Error(`Anlage kann nicht angehängt werden (beschädigtes oder geschütztes PDF?): ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Brief-PDF ablegen und mit dem Brief verknüpfen; ein vorheriges Brief-PDF wird gelöscht
 * (Dokument und Datei), damit beim Bearbeiten keine veralteten Fassungen liegen bleiben.
 */
export async function saveLetterPdf(
  tenantId: string,
  letterId: string,
  pdf: Buffer,
  doc: { name: string; category?: "BRIEF" | "ABRECHNUNG"; personId: string | null; propertyId?: string | null; leaseId?: string | null; unitId?: string | null },
) {
  const old = await prisma.letter.findFirst({ where: { id: letterId, tenantId }, select: { document: { select: { id: true, storageKey: true, propertyId: true } } } });
  const storageKey = await saveFile(pdf, ".pdf");
  const created = await prisma.document.create({
    data: {
      tenantId, personId: doc.personId, propertyId: doc.propertyId ?? old?.document?.propertyId ?? null, leaseId: doc.leaseId ?? null, unitId: doc.unitId ?? null, category: doc.category ?? "BRIEF",
      mime: "application/pdf", size: pdf.length, storageKey, name: doc.name,
    },
  });
  await prisma.letter.update({ where: { id: letterId }, data: { documentId: created.id } });
  if (old?.document) await removeDocument(old.document);
  return created;
}

async function removeDocument(d: { id: string; storageKey: string }) {
  await prisma.document.delete({ where: { id: d.id } }).catch(() => {});
  await deleteDocumentStorage(d.storageKey).catch(() => {}); // Datei kann an mehreren Dokumenten hängen
}

/** Brief-PDF aus den gespeicherten Feldern (neu) erzeugen. Nicht für Briefe mit festem PDF. */
export async function renderLetterPdf(tenantId: string, letterId: string, propertyId?: string | null) {
  const l = await prisma.letter.findFirst({ where: { id: letterId, tenantId } });
  if (!l) throw new Error("Brief nicht gefunden");
  if (l.fixedPdf) throw new Error("Das PDF dieses Briefs lässt sich nicht neu erzeugen");
  const pdf = await buildLetterPdf(tenantId, {
    recipient: l.recipient.split("\n"), subject: l.subject, body: l.body, place: l.place ?? "", date: l.letterDate ?? "",
  });
  return saveLetterPdf(tenantId, letterId, pdf, { name: letterPdfName(l.subject), personId: l.personId, propertyId });
}

/** Entwurf ohne PDF: ein vorhandenes Brief-PDF entfernen (nach dem Bearbeiten wäre es veraltet). */
export async function dropLetterPdf(tenantId: string, letterId: string) {
  const l = await prisma.letter.findFirst({ where: { id: letterId, tenantId }, select: { fixedPdf: true, document: { select: { id: true, storageKey: true } } } });
  if (!l?.document || l.fixedPdf) return;
  await prisma.letter.update({ where: { id: letterId }, data: { documentId: null } });
  await removeDocument(l.document);
}

/** Vor dem Versand: Entwürfe ohne PDF bekommen jetzt eins. */
export async function ensureLetterPdf(tenantId: string, letterId: string) {
  const l = await prisma.letter.findFirst({ where: { id: letterId, tenantId }, select: { documentId: true, fixedPdf: true } });
  if (l && !l.documentId && !l.fixedPdf) await renderLetterPdf(tenantId, letterId);
}

export async function submitLetter(tenantId: string, letterId: string, provider: LetterProvider, o: LetterOptions, testEmail?: string) {
  await ensureLetterPdf(tenantId, letterId);
  const letter = await prisma.letter.findFirst({
    where: { id: letterId, tenantId },
    include: { document: true, attachments: { select: { storageKey: true } } },
  });
  if (!letter?.document) throw new Error("Brief-PDF nicht gefunden");
  const pdf = await withAttachments(await readFile(letter.document.storageKey), letter.attachments, o.duplex);
  const cfg = await letterProviders(tenantId);
  const fileName = `Brief_${letter.id}.pdf`;
  let providerId: string;
  let statusText: string;
  let test: boolean; // Testumgebung/Testmodus: nichts wird gedruckt
  if (provider === "PINGEN") {
    if (!cfg.pingen) throw new Error("Pingen ist nicht eingerichtet");
    const r = await pingenSend(cfg.pingen, pdf, fileName, o);
    providerId = r.id;
    statusText = r.status;
    test = !!cfg.pingen.staging;
    if (!cfg.pingen.orgId) await prisma.tenant.update({ where: { id: tenantId }, data: { pingenOrgId: r.orgId } });
  } else {
    if (!cfg.epost) throw new Error("Deutsche Post (E-POST) ist nicht eingerichtet");
    const addr = splitAddress(letter.recipient.split("\n"));
    if (!addr) throw new Error("Die Anschrift braucht eine Zeile „PLZ Ort“");
    // E-POST nimmt nur PDF/A-1b an: der Brief ist es, mit Anlagen (#66) wird umgewandelt.
    const epostPdf = letter.attachments.length ? await toPdfA1b(pdf) : pdf;
    const r = await epostSend(cfg.epost, epostPdf, fileName, addr, o, { testEmail, custom: letter.id });
    providerId = r.id;
    statusText = "";
    test = !!cfg.epost.test;
  }
  await setLetterStatus(letter.id, "EINGEREICHT", statusText, { provider, providerId, sentAt: new Date(), options: { ...o, test } });
}

/** Status setzen und im Verlauf festhalten (#72). */
export async function setLetterStatus(
  id: string,
  status: LetterStatus,
  statusText: string | null,
  extra: Omit<Prisma.LetterUpdateInput, "status" | "statusText"> = {},
) {
  await prisma.$transaction([
    prisma.letter.update({ where: { id }, data: { ...extra, status, statusText } }),
    prisma.letterStatusEvent.create({ data: { letterId: id, status, statusText } }),
  ]);
}

/** Beim Anbieter noch abzufragen: Briefe unterwegs, dazu zugestellte Pingen-Briefe ohne Beleg (das Bild kann später kommen). */
export const lettersInTransit = (tenantId: string): Prisma.LetterWhereInput => ({
  tenantId, providerId: { not: null },
  OR: [
    { status: { in: ["EINGEREICHT", "VERSENDET"] } },
    { status: "ZUGESTELLT", provider: "PINGEN", proofId: null, options: { path: ["product"], equals: "registered" }, sentAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
  ],
});

/** Status offener Briefe beim Anbieter abfragen. Liefert die Zahl geänderter Briefe. */
export async function refreshLetterStatus(tenantId: string) {
  const open = await prisma.letter.findMany({
    where: lettersInTransit(tenantId),
    orderBy: { sentAt: "desc" },
    take: 50,
  });
  if (open.length === 0) return 0;
  const cfg = await letterProviders(tenantId);
  let changed = 0;
  for (const l of open) {
    try {
      let status: "EINGEREICHT" | "VERSENDET" | "ZUGESTELLT" | "FEHLER";
      let text: string;
      if (l.provider === "PINGEN" && cfg.pingen) {
        const info = await pingenLetter(cfg.pingen, l.providerId!);
        text = info.status;
        status = mapPingenStatus(text);
        // Preis, Seiten, Sendungsnummer: sobald Pingen sie kennt
        const extra: Prisma.LetterUpdateInput = {};
        if (info.price !== null && (l.price === null || Number(l.price) !== info.price)) Object.assign(extra, { price: info.price, priceCurrency: info.currency });
        if (info.pages !== null && info.pages !== l.pages) extra.pages = info.pages;
        if (info.tracking && info.tracking !== l.trackingNumber) extra.trackingNumber = info.tracking;
        if (Object.keys(extra).length) {
          await prisma.letter.update({ where: { id: l.id }, data: extra });
          if (status === l.status && text === (l.statusText ?? "")) changed++;
        }
        // Einschreiben: Zustelldatum, Ort und Beleg aus den Ereignissen; Fehler hier hält den Status nicht auf
        if (isRegistered(l.options) && status !== "FEHLER") {
          const d = await fetchPingenDelivery(cfg.pingen, l).catch(() => null);
          if (d?.delivered || l.status === "ZUGESTELLT") status = "ZUGESTELLT";
          if (d?.changed && status === l.status) changed++;
        }
      } else if (l.provider === "EPOST" && cfg.epost) {
        const r = await epostStatus(cfg.epost, l.providerId!);
        status = mapEpostStatus(r.statusId);
        text = r.text;
      } else continue;
      if (status !== l.status || text !== (l.statusText ?? "")) {
        await setLetterStatus(l.id, status, text);
        changed++;
      }
    } catch {
      // einzelner Abruf fehlgeschlagen (Netz, Anbieter): beim nächsten Mal erneut
    }
  }
  return changed;
}

/**
 * Empfänger für „Neuer Brief“: alle Kontakte mit Anschrift. Hat ein Kontakt keine
 * eigene Anschrift, aber einen laufenden Mietvertrag, gilt die Adresse des Objekts.
 */
export async function letterRecipients(tenantId: string, personIds?: string[]) {
  const now = new Date();
  const persons = await prisma.person.findMany({
    where: { tenantId, ...(personIds ? { id: { in: personIds } } : {}) },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true, firstName: true, lastName: true, address: true,
      renters: {
        where: { lease: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] } },
        select: { lease: { select: { unit: { select: { building: { select: { property: { select: { street: true, zip: true, city: true } } } } } } } } },
        take: 1,
      },
    },
  });
  return persons.map((p) => {
    const name = `${p.firstName} ${p.lastName}`.trim();
    const prop = p.renters[0]?.lease.unit.building.property;
    const own = (p.address ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const address = own.length ? own : prop ? [prop.street, `${prop.zip} ${prop.city}`] : [];
    return { id: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}`, address: [name, ...address] };
  });
}

type Addressee = { label: string; address: string[] };

/**
 * Serienbrief: je Gruppe (Mieter eines Vertrags bzw. ein Eigentümer) ein Brief an die Anschrift
 * der ersten Person; alle Namen in der Namenszeile, solange sie ins Anschriftfeld passt.
 * Ohne vollständige Anschrift (Name, Straße, PLZ Ort) landet die Gruppe in `skipped`.
 */
export function serialLetters(groups: string[][], addressees: Map<string, Addressee>) {
  // personIds: alle Empfänger des Briefs (für die Begrüßung, #170), personId = der erste
  const letters: { personId: string; personIds: string[]; recipient: string[] }[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const ids = g.filter((id) => addressees.has(id) && !seen.has(id));
    if (ids.length === 0) continue;
    ids.forEach((id) => seen.add(id));
    const first = addressees.get(ids[0])!;
    if (first.address.length < 3) {
      skipped.push(first.label);
      continue;
    }
    const names = ids.map((id) => addressees.get(id)!.address[0]).join(", ");
    letters.push({ personId: ids[0], personIds: ids, recipient: [names.length <= 50 ? names : first.address[0], ...first.address.slice(1)].slice(0, MAX_RECIPIENT_LINES) });
  }
  return { letters, skipped };
}

/** Empfänger eines Serienbriefs: Mieter je laufendem Vertrag oder jeder Eigentümer eines Objekts. */
export async function serialLetterRecipients(tenantId: string, propertyId: string, audience: "MIETER" | "EIGENTUEMER") {
  const now = new Date();
  const groups =
    audience === "EIGENTUEMER"
      ? (await prisma.owner.findMany({ where: { tenantId, unit: { building: { propertyId } } }, select: { personId: true } })).map((o) => [o.personId])
      : (
          await prisma.lease.findMany({
            where: { tenantId, unit: { building: { propertyId } }, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
            select: { renters: { select: { personId: true } } },
            orderBy: { unit: { label: "asc" } },
          })
        ).map((l) => l.renters.map((r) => r.personId));
  const ids = [...new Set(groups.flat())];
  const addressees = new Map((await letterRecipients(tenantId, ids)).map((r) => [r.id, r]));
  return serialLetters(groups, addressees);
}
