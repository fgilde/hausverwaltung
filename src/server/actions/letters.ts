"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWriter, type SessionUser } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { encryptSecret } from "@/lib/crypto";
import { deleteDocumentStorage } from "@/lib/document-file";
import { isEmptyHtml } from "@/server/mail-sanitize";
import type { ActionState } from "@/lib/schemas";
import { pingenPing } from "@/lib/adapters/pingen";
import { epostPing } from "@/lib/adapters/epost";
import { MAX_RECIPIENT_LINES } from "@/server/letter-pdf";
import {
  dropLetterPdf, fillPersonPlaceholders, greetingFromForm, withGreeting, refreshLetterStatus, letterProviders, setLetterStatus, letterAttachmentDocs, letterRecipients, senderLines,
  renderLetterPdf, saveLetterPdf, serialLetterRecipients, serialLetters, tenantGreeting, type LetterProvider, type LetterOptions,
} from "@/server/letters";
import { letterEditable } from "@/lib/letter-draft";
import { getLocale } from "next-intl/server";
import { date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { dunningLetterBody } from "@/lib/dunning";
import { dunningFor } from "@/server/dunning";
import { fileWohnungsgeber, wohnungsgeberPdf } from "@/server/wohnungsgeber";
import { deliverLetter, queueLetter, type QueueResult } from "@/server/outbox";
import { ensureStatementRun, markStatementSent, resendBlocked } from "@/server/statement-runs";
import { statementPdfFor } from "@/server/statement-pdf";
import { money } from "@/lib/format";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { queueEmails } from "@/server/outbox";
import { lastRentChange, rentIncreaseText, requestTooEarly } from "@/lib/rent-increase";

// Briefe (#58): erstellen (PDF, DIN 5008), ablegen und per Pingen oder Deutscher Post versenden.

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function providerOf(fd: FormData): LetterProvider | null {
  const p = str(fd.get("provider"));
  return p === "PINGEN" || p === "EPOST" ? p : null;
}

/** Versandoptionen aus dem Formular; „Versandart“ wird je Anbieter übersetzt. */
function optionsOf(fd: FormData, provider: LetterProvider): LetterOptions {
  const mode = str(fd.get("mode")); // standard | fast | registered
  return {
    color: fd.get("color") === "on",
    duplex: fd.get("duplex") === "on",
    ...(provider === "PINGEN"
      ? { product: mode === "fast" ? "fast" : mode === "registered" ? "registered" : "cheap" }
      : { registered: mode === "registered" ? "Einwurf Einschreiben" : null }),
  };
}

/**
 * Brief (Status Entwurf) anlegen und das PDF erzeugen und ablegen. Mit draft bleibt es beim
 * gespeicherten Entwurf ohne PDF; das PDF entsteht beim Erstellen bzw. spätestens beim Versand.
 */
async function storeLetter(
  user: SessionUser,
  l: {
    personId: string | null; recipient: string[]; subject: string; body: string; place: string; date: string; attachmentIds: string[]; propertyId?: string;
    pdf?: { data: Buffer; name: string; category: "ABRECHNUNG"; leaseId?: string | null; unitId?: string | null }; // fertiges Brief-PDF statt aus dem Text (Abrechnung per Post)
  },
  opts: { draft?: boolean } = {},
) {
  const letter = await prisma.letter.create({
    data: {
      tenantId: user.tenantId, personId: l.personId, recipient: l.recipient.join("\n"), subject: l.subject, body: l.body, sentById: user.id,
      place: l.place || null, letterDate: l.date || null, fixedPdf: !!l.pdf,
      statusEvents: { create: { status: "ENTWURF" } },
      attachments: { connect: l.attachmentIds.map((id) => ({ id })) },
    },
  });
  if (l.pdf) {
    await saveLetterPdf(user.tenantId, letter.id, l.pdf.data, { name: l.pdf.name, category: l.pdf.category, personId: l.personId, propertyId: l.propertyId, leaseId: l.pdf.leaseId, unitId: l.pdf.unitId });
  } else if (!opts.draft) {
    await renderLetterPdf(user.tenantId, letter.id, l.propertyId);
  }
  await audit(user, "CREATE", "Letter", letter.id, opts.draft ? `Entwurf: ${l.subject}` : l.subject);
  return letter;
}

/** Empfänger, Betreff und Text aus dem Brief-Formular prüfen (Anlegen und Bearbeiten). */
function letterFields(fd: FormData): { recipient: string[]; subject: string; body: string } | { error: string } {
  const recipient = str(fd.get("recipient")).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const subject = str(fd.get("subject"));
  const body = str(fd.get("body"));
  if (recipient.length < 2) return { error: "Bitte die vollständige Anschrift angeben (Name, Straße, PLZ Ort)" };
  if (recipient.length > MAX_RECIPIENT_LINES) return { error: `Die Anschrift darf höchstens ${MAX_RECIPIENT_LINES} Zeilen haben` };
  if (!subject || isEmptyHtml(body)) return { error: "Betreff und Text sind Pflicht" };
  return { recipient, subject, body };
}

const isDraft = (fd: FormData) => fd.get("draft") === "1";

const letterError = async (id: string) =>
  (await prisma.letter.findUnique({ where: { id }, select: { statusText: true } }))?.statusText ?? "Versand fehlgeschlagen";

/** Mit Versandweg über den Postausgang einplanen (#79), sonst bleibt der Brief Entwurf. */
async function queueFromForm(user: SessionUser, letterId: string, fd: FormData): Promise<ActionState> {
  const provider = providerOf(fd);
  if (!provider) return { ok: true };
  const notice = await queueLetter(user.tenantId, letterId, provider, optionsOf(fd, provider), user);
  return notice === "failed" ? { error: await letterError(letterId) } : { ok: true, notice };
}

/** Anschrift eines Kontakts (eigene Anschrift oder Objekt des laufenden Vertrags), Name zuerst. */
async function postalAddress(tenantId: string, personId: string) {
  return (await letterRecipients(tenantId, [personId]))[0]?.address ?? [];
}

/** Ort/Datum für die Datumszeile, wie im Brief-Dialog vorbelegt. */
async function placeAndDate(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { address: true } });
  return { place: senderLines(t?.address).city, date: date(new Date(), await getDateLocale(await getLocale())) };
}

/** Mahnung als Brief (#78): Text der zuletzt erstellten Mahnstufe, an den ersten Mieter. */
export async function letterDunning(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const res = await dunningFor(user.tenantId, str(fd.get("chargeId")));
  if (!res) return { error: "Sollstellung nicht gefunden" };
  if (!res.renter) return { error: "Kein Mieter am Vertrag hinterlegt" };
  const recipient = await postalAddress(user.tenantId, res.renter.id);
  if (recipient.length < 3) return { error: "Für den Mieter ist keine Anschrift hinterlegt" };
  const letter = await storeLetter(user, {
    personId: res.renter.id, propertyId: res.property.id, recipient: recipient.slice(0, MAX_RECIPIENT_LINES),
    subject: `${res.doc.title} · ${res.property.name} ${res.lease.unit.label}`, body: dunningLetterBody(res.input),
    ...(await placeAndDate(user.tenantId)), attachmentIds: [],
  });
  const out = await queueFromForm(user, letter.id, fd);
  revalidatePath("/", "layout");
  return out;
}

/**
 * Wohnungsgeberbestätigung als Brief (#78): kurzes Anschreiben an die Mieter, die
 * (unterschriebene) Bestätigung als Anlage. Die Bestätigung wird zudem abgelegt (#75).
 */
export async function letterWohnungsgeber(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const opt = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  const res = await wohnungsgeberPdf(user.tenantId, str(fd.get("leaseId")), opt);
  if (!res) return { error: "Mietvertrag nicht gefunden" };
  const { lease, property } = res;
  const first = lease.renters[0]?.person;
  if (!first) return { error: "Kein Mieter am Vertrag hinterlegt" };
  const address = await postalAddress(user.tenantId, first.id);
  if (address.length < 3) return { error: "Für den Mieter ist keine Anschrift hinterlegt" };
  const names = lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ");
  const doc = await fileWohnungsgeber(user.tenantId, res);
  const letter = await storeLetter(user, {
    personId: first.id, propertyId: property.id,
    // alle Mieter in der Namenszeile, solange sie ins Anschriftfeld passt
    recipient: [names.length <= 50 ? names : address[0], ...address.slice(1)].slice(0, MAX_RECIPIENT_LINES),
    subject: "Ihre Wohnungsgeberbestätigung",
    body:
      `${await tenantGreeting(user.tenantId, lease.renters.map((r) => r.person))},\n\nanbei erhalten Sie die Wohnungsgeberbestätigung für Ihre Wohnung ` +
      `${property.street}, ${property.zip} ${property.city} (${lease.unit.label}). ` +
      `Bitte legen Sie sie bei der Anmeldung beim Bürgeramt vor.\n\nMit freundlichen Grüßen\n${property.tenant.name}`,
    ...(await placeAndDate(user.tenantId)), attachmentIds: [doc.id],
  });
  const out = await queueFromForm(user, letter.id, fd);
  revalidatePath("/", "layout");
  return out;
}

export async function createLetter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const fields = letterFields(fd);
  if ("error" in fields) return fields;
  const { recipient, subject, body } = fields;
  let personId: string | null = str(fd.get("personId")) || null;
  if (personId && !(await prisma.person.findFirst({ where: { id: personId, tenantId: user.tenantId }, select: { id: true } }))) personId = null;

  const attachments = await letterAttachmentDocs(user.tenantId, fd.getAll("documentIds").map(String));
  // Vorlagen-Platzhalter für die gewählte Person füllen (#130)
  // Begrüßung (#170): Form je Brief, optional automatisch als erster Absatz
  const greet = greetingFromForm(fd);
  const filled = await fillPersonPlaceholders(user.tenantId, personId, subject, body, greet);
  const draft = isDraft(fd);
  const letter = await storeLetter(user, {
    personId, recipient, subject: filled.subject, body: greet.auto ? withGreeting(filled.body, filled.greeting) : filled.body, place: str(fd.get("place")), date: str(fd.get("date")), attachmentIds: attachments.map((a) => a.id),
  }, { draft });

  const out = draft ? { ok: true } : await queueFromForm(user, letter.id, fd);
  revalidatePath("/", "layout");
  return out;
}

/**
 * Brief bearbeiten, solange er nicht eingereicht ist (Entwurf oder fehlgeschlagen). Mit draft
 * bleibt er Entwurf ohne PDF (ein altes PDF entfällt), sonst wird das PDF neu erzeugt und der
 * Brief mit Versandweg eingeplant.
 */
export async function updateLetter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const letter = await prisma.letter.findFirst({ where: { id, tenantId: user.tenantId }, select: { status: true, fixedPdf: true, personId: true } });
  if (!letter) return { error: "Brief nicht gefunden" };
  if (!letterEditable(letter)) return { error: "Der Brief wurde bereits eingereicht und lässt sich nicht mehr bearbeiten" };
  const fields = letterFields(fd);
  if ("error" in fields) return fields;
  const attachments = await letterAttachmentDocs(user.tenantId, fd.getAll("documentIds").map(String));
  const filled = await fillPersonPlaceholders(user.tenantId, letter.personId, fields.subject, fields.body);
  // nur solange noch nicht eingereicht (Postausgang oder Versand könnten parallel zugreifen)
  const { count } = await prisma.letter.updateMany({
    where: { id, tenantId: user.tenantId, status: { in: ["ENTWURF", "FEHLER"] }, fixedPdf: false },
    data: { recipient: fields.recipient.join("\n"), subject: filled.subject, body: filled.body, place: str(fd.get("place")) || null, letterDate: str(fd.get("date")) || null },
  });
  if (!count) return { error: "Der Brief wurde bereits eingereicht und lässt sich nicht mehr bearbeiten" };
  await prisma.letter.update({ where: { id }, data: { attachments: { set: attachments.map((a) => ({ id: a.id })) } } });
  if (letter.status === "FEHLER") await setLetterStatus(id, "ENTWURF", "bearbeitet");
  const draft = isDraft(fd);
  if (draft) await dropLetterPdf(user.tenantId, id);
  else await renderLetterPdf(user.tenantId, id);
  await audit(user, "UPDATE", "Letter", id, draft ? `Entwurf bearbeitet: ${filled.subject}` : `bearbeitet: ${filled.subject}`);
  const out = draft ? { ok: true } : await queueFromForm(user, id, fd);
  revalidatePath("/", "layout");
  return out;
}

/** Viele Briefe einplanen: Ergebnis wie bei einem, Fehlschläge und übersprungene Empfänger als Hinweis. */
async function queueMany(user: SessionUser, ids: string[], fd: FormData, skipped: string[]): Promise<ActionState> {
  const provider = providerOf(fd);
  let notice: QueueResult | undefined;
  let failed = 0;
  if (provider) {
    for (const id of ids) {
      const n = await queueLetter(user.tenantId, id, provider, optionsOf(fd, provider), user);
      if (n === "failed") failed++;
      else notice = n;
    }
  }
  revalidatePath("/", "layout");
  const info = [
    skipped.length ? `Ohne vollständige Anschrift übersprungen: ${skipped.join(", ")}` : "",
    failed ? `${failed} von ${ids.length} Briefen nicht eingereicht, Fehler stehen unter Briefe` : "",
  ].filter(Boolean).join(". ");
  if (failed === ids.length && failed > 0) return { error: info };
  return { ok: true, notice, info: info || undefined };
}

/** Serienbrief: ein Brief je laufendem Mietvertrag bzw. je Eigentümer eines Objekts, Platzhalter je Empfänger. */
export async function bulkLetter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const propertyId = str(fd.get("propertyId"));
  const audience = str(fd.get("audience")) === "EIGENTUEMER" ? "EIGENTUEMER" : "MIETER";
  const subject = str(fd.get("subject"));
  const body = str(fd.get("body"));
  if (!subject || isEmptyHtml(body)) return { error: "Betreff und Text sind Pflicht" };
  const prop = await prisma.property.findFirst({ where: { id: propertyId, tenantId: user.tenantId }, select: { id: true } });
  if (!prop) return { error: "Objekt nicht gefunden" };
  const { letters, skipped } = await serialLetterRecipients(user.tenantId, prop.id, audience);
  if (letters.length === 0) return { error: skipped.length ? `Keine vollständige Anschrift hinterlegt: ${skipped.join(", ")}` : "Keine Empfänger gefunden" };

  const attachments = await letterAttachmentDocs(user.tenantId, fd.getAll("documentIds").map(String));
  const draft = isDraft(fd);
  const ids: string[] = [];
  const greet = greetingFromForm(fd);
  for (const l of letters) {
    // Begrüßung für alle Empfänger des Briefs, z. B. alle Mieter eines Vertrags (#170)
    const filled = await fillPersonPlaceholders(user.tenantId, l.personId, subject, body, { ...greet, personIds: l.personIds });
    const letter = await storeLetter(user, {
      personId: l.personId, propertyId: prop.id, recipient: l.recipient, subject: filled.subject,
      body: greet.auto ? withGreeting(filled.body, filled.greeting) : filled.body,
      place: str(fd.get("place")), date: str(fd.get("date")), attachmentIds: attachments.map((a) => a.id),
    }, { draft });
    ids.push(letter.id);
  }
  if (draft) {
    revalidatePath("/", "layout");
    return { ok: true, info: skipped.length ? `Ohne vollständige Anschrift übersprungen: ${skipped.join(", ")}` : undefined };
  }
  return queueMany(user, ids, fd, skipped);
}

/** Betriebskostenabrechnung per Post: die Einzelabrechnung (DIN-Brief mit Anschriftfeld) je Mietvertrag als Brief. */
export async function letterStatementToTenants(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const propertyId = str(fd.get("propertyId"));
  const year = Number(fd.get("year")) || new Date().getFullYear();
  const blocked = await resendBlocked(user.tenantId, propertyId, year, fd);
  if (blocked) return { error: blocked };
  // Versand schreibt die Abrechnung fest: PDF, Buchung und Übersicht beziehen sich auf diesen Stand
  const { st, run } = await ensureStatementRun(user.tenantId, propertyId, year, user.email);
  if (!st.property) return { error: "Objekt nicht gefunden" };
  const units = st.units.filter((u) => u.leaseId && !u.flatRate && u.renterPersonIds.length); // Pauschale: keine Abrechnung (#110)
  const sentKeys: string[] = [];
  const addressees = new Map((await letterRecipients(user.tenantId, [...new Set(units.flatMap((u) => u.renterPersonIds))])).map((r) => [r.id, r]));
  const ids: string[] = [];
  const skipped: string[] = [];
  for (const u of units) {
    // je Vertrag einzeln, damit derselbe Mieter in zwei Einheiten zwei Abrechnungen bekommt
    const { letters } = serialLetters([u.renterPersonIds], addressees);
    if (!letters.length) {
      skipped.push(u.label);
      continue;
    }
    // ponytail: rechnet die Abrechnung je Mietverhältnis neu, wie der Mailversand
    const single = await statementPdfFor(user.tenantId, propertyId, year, u.key);
    if (!single) continue;
    const subject = `Betriebskostenabrechnung ${st.period.label} · ${u.label}`; // "2025" bzw. "2025/26", wie der Mailversand
    const letter = await storeLetter(user, {
      personId: letters[0].personId, propertyId, recipient: letters[0].recipient, subject, body: subject, place: "", date: "", attachmentIds: [],
      pdf: { data: single.pdf, name: `Abrechnung ${st.period.label.replace("/", "-")} - ${u.label}.pdf`, category: "ABRECHNUNG", leaseId: u.leaseId, unitId: u.id },
    });
    ids.push(letter.id);
    sentKeys.push(u.key);
  }
  if (ids.length === 0) return { error: skipped.length ? `Keine vollständige Anschrift hinterlegt: ${skipped.join(", ")}` : "Keine Abrechnungen zu versenden" };
  const res = await queueMany(user, ids, fd, skipped);
  // ponytail: als versendet gilt das Einplanen; ohne Versandweg (Entwurf) wird der Versand von Hand vermerkt
  if (!res.error && providerOf(fd)) await markStatementSent(run.id, sentKeys);
  return res;
}

/** Bereits erstellten Brief (Entwurf oder fehlgeschlagen) versenden. */
export async function sendLetter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const provider = providerOf(fd);
  if (!provider) return { error: "Bitte einen Versandweg wählen" };
  const letter = await prisma.letter.findFirst({ where: { id, tenantId: user.tenantId }, select: { status: true } });
  if (!letter) return { error: "Brief nicht gefunden" };
  if (letter.status !== "ENTWURF" && letter.status !== "FEHLER") return { error: "Brief wurde bereits eingereicht" };
  const notice = await queueLetter(user.tenantId, id, provider, optionsOf(fd, provider), user);
  await audit(user, "UPDATE", "Letter", id, `Versand ${provider}`);
  revalidatePath("/", "layout");
  return notice === "failed" ? { error: await letterError(id) } : { ok: true, notice };
}

/** Geplanten Brief sofort einreichen (#79), mit dem beim Einplanen gewählten Versandweg. */
export async function sendLetterNow(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const letter = await prisma.letter.findFirst({ where: { id, tenantId: user.tenantId, status: "GEPLANT" }, select: { provider: true, options: true } });
  if (!letter || (letter.provider !== "PINGEN" && letter.provider !== "EPOST")) return;
  const { count } = await prisma.letter.updateMany({ where: { id, status: "GEPLANT" }, data: { status: "ENTWURF" } });
  if (!count) return; // der Hintergrundjob war schneller
  await deliverLetter(user.tenantId, id, letter.provider, (letter.options ?? {}) as LetterOptions, user.email ?? undefined);
  await audit(user, "UPDATE", "Letter", id, `Versand ${letter.provider}`);
  revalidatePath("/", "layout");
}

/** Geplanten Brief anhalten: bleibt Entwurf, bis er erneut versendet wird. */
export async function holdLetter(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const letter = await prisma.letter.findFirst({ where: { id, tenantId: user.tenantId, status: "GEPLANT" }, select: { id: true } });
  if (!letter) return;
  await setLetterStatus(id, "ENTWURF", "angehalten", { scheduledAt: null });
  await audit(user, "UPDATE", "Letter", id, "angehalten");
  revalidatePath("/", "layout");
}

export async function refreshLetters(_p: ActionState, _fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  await refreshLetterStatus(user.tenantId);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteLetter(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const letter = await prisma.letter.findFirst({ where: { id, tenantId: user.tenantId }, include: { document: true } });
  if (!letter) return;
  await prisma.letter.delete({ where: { id: letter.id } });
  // Das erzeugte Brief-PDF mitlöschen (#70), sonst bleibt es verwaist in den Dokumenten.
  if (letter.document) {
    await prisma.document.delete({ where: { id: letter.document.id } });
    await deleteDocumentStorage(letter.document.storageKey).catch(() => {});
  }
  await audit(user, "DELETE", "Letter", id);
  revalidatePath("/", "layout");
}

// --- Einstellungen: Zugangsdaten der Anbieter (nur Admin) ---

export async function updateLetterConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const provider = providerOf(fd);
  // Secret-Felder: leer = unverändert lassen
  const secret = (field: string, column: string) => (str(fd.get(field)) ? { [column]: encryptSecret(str(fd.get(field))) } : {});
  if (provider === "PINGEN") {
    const clientId = str(fd.get("pingenClientId")) || null;
    await prisma.tenant.update({
      where: { id: user.tenantId },
      data: clientId
        ? {
            pingenClientId: clientId,
            pingenOrgId: str(fd.get("pingenOrgId")) || null,
            pingenStaging: fd.get("pingenStaging") === "on",
            letterAutoRefresh: fd.get("letterAutoRefresh") === "on",
            ...secret("pingenClientSecret", "pingenClientSecretEnc"),
          }
        : { pingenClientId: null, pingenClientSecretEnc: null, pingenOrgId: null }, // leere Client-ID = Pingen entfernen
    });
  } else if (provider === "EPOST") {
    const vendorId = str(fd.get("epostVendorId")) || null;
    const ekp = str(fd.get("epostEkp")) || null;
    if (ekp && !/^\d{10}$/.test(ekp)) return { error: "Die EKP ist 10-stellig" };
    await prisma.tenant.update({
      where: { id: user.tenantId },
      data: vendorId
        ? {
            epostVendorId: vendorId,
            epostEkp: ekp,
            epostTest: fd.get("epostTest") === "on",
            ...secret("epostPassword", "epostPasswordEnc"),
            ...secret("epostSecret", "epostSecretEnc"),
          }
        : { epostVendorId: null, epostEkp: null, epostPasswordEnc: null, epostSecretEnc: null },
    });
  } else return { error: "Unbekannter Anbieter" };
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Briefversand ${provider}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function testLetterConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const provider = providerOf(fd);
  const cfg = await letterProviders(user.tenantId);
  try {
    if (provider === "PINGEN") {
      if (!cfg.pingen) return { error: "Pingen ist nicht vollständig eingerichtet" };
      await pingenPing(cfg.pingen);
    } else if (provider === "EPOST") {
      if (!cfg.epost) return { error: "E-POST ist nicht vollständig eingerichtet" };
      await epostPing(cfg.epost);
    } else return { error: "Unbekannter Anbieter" };
    return { ok: true };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

/**
 * Mieterhöhungsverlangen (#155) an die Mieter: per E-Mail über den Postausgang (verzögert, anhaltbar)
 * oder als Brief-Entwurf (PDF, Versand unter Kommunikation › Briefe). Die Erhöhung merkt sich E-Mail
 * bzw. Brief; Versand und Zugang ergeben sich daraus.
 */
export async function requestRentIncrease(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const channel = str(fd.get("channel")) === "LETTER" ? "LETTER" : "EMAIL";
  const adj = await prisma.rentAdjustment.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId, type: "ZUSTIMMUNG" },
    include: {
      lease: {
        include: {
          unit: { include: { building: { include: { property: true } } } },
          renters: { include: { person: { select: { id: true, firstName: true, lastName: true, email: true, salutation: true } } } },
          adjustments: { where: { OR: [{ applied: true }, { type: "ZUSTIMMUNG", status: "ZUGESTIMMT" }] }, select: { id: true, effectiveDate: true, newRentCold: true } },
        },
      },
    },
  });
  if (!adj) return { error: "Mieterhöhung nicht gefunden" };
  if (adj.emailId || adj.letterId || adj.status !== "ENTWURF") return { error: "Für diese Erhöhung ist schon angefragt" };
  const { lease } = adj;
  const steps = lease.adjustments.filter((x) => x.id !== adj.id).map((x) => ({ effectiveDate: x.effectiveDate, newRentCold: Number(x.newRentCold) }));
  const now = new Date();
  const early = requestTooEarly(lastRentChange(lease.startDate, steps, now), now);
  if (early) return { error: `Frühestens ab ${date(early, "de")} anfragen: ein Jahr nach der letzten Mieterhöhung (§ 558 Abs. 1 BGB)` };
  const property = lease.unit.building.property;
  const currency = await getTenantCurrency(user.tenantId);
  const renters = lease.renters.map((r) => r.person);
  const text = rentIncreaseText({
    names: renters.map((p) => `${p.firstName} ${p.lastName}`.trim()).join(", "),
    greeting: await tenantGreeting(user.tenantId, renters),
    unit: lease.unit.label,
    property: `${property.name}, ${property.street}, ${property.zip} ${property.city}`,
    oldRent: money(Number(lease.rentCold), "de", currency, true),
    newRent: money(Number(adj.newRentCold), "de", currency, true),
    reason: adj.reason ?? "",
  });
  const tenantName = (await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } }))?.name ?? "";
  const body = [...text.paragraphs.slice(0, -1), `${text.paragraphs.at(-1)}\n${tenantName}`].join("\n\n");

  if (channel === "EMAIL") {
    const to = [...new Set(renters.map((p) => p.email?.trim()).filter(Boolean))].join(", ");
    if (!to) return { error: "Kein Mieter mit E-Mail-Adresse hinterlegt" };
    const msg = await prisma.emailMessage.create({ data: { tenantId: user.tenantId, toAddress: to, subject: text.subject, body, status: "ENTWURF" } });
    await audit(user, "CREATE", "EmailMessage", msg.id, text.subject);
    await prisma.rentAdjustment.update({ where: { id: adj.id }, data: { emailId: msg.id, requestedAt: now } });
    const notice = await queueEmails(user.tenantId, [msg.id], user);
    revalidatePath("/", "layout");
    return { ok: true, notice };
  }
  const { letters, skipped } = serialLetters(
    [renters.map((p) => p.id)],
    new Map((await letterRecipients(user.tenantId, renters.map((p) => p.id))).map((r) => [r.id, r])),
  );
  if (!letters.length) return { error: `Keine vollständige Anschrift hinterlegt${skipped.length ? `: ${skipped.join(", ")}` : ""}` };
  const letter = await storeLetter(user, {
    personId: letters[0].personId, propertyId: property.id, recipient: letters[0].recipient, subject: text.subject, body,
    ...(await placeAndDate(user.tenantId)), attachmentIds: [],
  });
  await prisma.rentAdjustment.update({ where: { id: adj.id }, data: { letterId: letter.id, requestedAt: now } });
  revalidatePath("/", "layout");
  return { ok: true, error: "Brief als Entwurf angelegt: unter Kommunikation › Briefe prüfen und versenden" }; // ok + error = Hinweis-Toast (CrudDialog)
}
