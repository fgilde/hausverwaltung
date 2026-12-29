"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { addressLine, buildingAddress } from "@/lib/building-address";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { deliverEmail, queueEmails, updateEmailDraft } from "@/server/outbox";
import { emailSchema, type ActionState } from "@/lib/schemas";
import { renderTemplate, templateContext } from "@/lib/template";
import { greeting, parseGreetingStyle } from "@/lib/greeting";
import { sanitizeMailHtml, isEmptyHtml } from "@/server/mail-sanitize";
import { htmlToText, escapeHtml, textToHtml } from "@/lib/mail-html";
import { fileWohnungsgeber, wohnungsgeberPdf } from "@/server/wohnungsgeber";
import { tenantGreeting } from "@/server/letters";
import { refIds, threadKey } from "@/lib/inbound";
import { threadWhere } from "@/lib/threads";

/**
 * Antwort-Kontext (#43): Vorgänger-Mail (ein- oder ausgehend) → Thread und
 * References. Ohne gültige Angabe: neue Unterhaltung.
 */
async function replyContext(tenantId: string, kind: string, id: string) {
  if (!id) return {};
  const prev =
    kind === "out"
      ? await prisma.emailMessage.findFirst({ where: { id, tenantId }, select: { id: true, threadId: true, messageId: true, references: true } })
      : await prisma.inboundEmail.findFirst({ where: { id, tenantId }, select: { id: true, threadId: true, messageId: true, references: true } });
  if (!prev) return {};
  // Alle bekannten Message-IDs der Unterhaltung, chronologisch (Vorgänger zuletzt),
  // damit das Mailprogramm des Empfängers den Thread auch ohne lückenlose Header erkennt.
  const threadId = threadKey(prev);
  const where = threadWhere(tenantId, threadId);
  const [outs, ins] = await Promise.all([
    prisma.emailMessage.findMany({ where: { ...where, messageId: { not: null } }, select: { messageId: true, createdAt: true } }),
    prisma.inboundEmail.findMany({ where, select: { messageId: true, receivedAt: true } }),
  ]);
  const chain = [...outs.map((o) => ({ id: o.messageId, at: o.createdAt })), ...ins.map((i) => ({ id: i.messageId, at: i.receivedAt }))]
    .sort((x, y) => x.at.getTime() - y.at.getTime())
    .map((x) => x.id ?? "");
  // ponytail: References auf die letzten 20 IDs gekürzt, reicht für jedes Mailprogramm
  const refs = refIds(prev.references, chain.filter((id) => id !== prev.messageId), prev.messageId).slice(-20);
  return { threadId, references: refs.join(" ") || null };
}

/** Felder und Anhänge aus dem E-Mail-Formular prüfen (Anlegen und Bearbeiten). */
function emailFields(fd: FormData) {
  // Formatierte Nachricht (#56): HTML bereinigen, Text-Variante serverseitig ableiten.
  const html = sanitizeMailHtml(String(fd.get("html") ?? ""));
  if (isEmptyHtml(html)) return { error: "Nachricht fehlt" };
  const r = emailSchema.safeParse({ ...Object.fromEntries(fd), body: htmlToText(html) });
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  return { data: { ...r.data, html }, docIds: fd.getAll("documentIds").map(String).filter(Boolean) };
}

export async function createEmail(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const fields = emailFields(fd);
  if ("error" in fields) return fields;
  const { data, docIds } = fields;

  // Angehängte Dokumente (documentId je Checkbox) — auf Mandant prüfen.
  if (docIds.length) {
    const count = await prisma.document.count({ where: { id: { in: docIds }, tenantId: user.tenantId } });
    if (count !== docIds.length) return { error: "Dokument nicht gefunden" };
  }

  const reply = await replyContext(user.tenantId, String(fd.get("replyKind") ?? ""), String(fd.get("replyId") ?? ""));
  const msg = await prisma.emailMessage.create({
    data: {
      ...data,
      ...reply,
      tenantId: user.tenantId,
      status: "ENTWURF",
      attachments: { create: docIds.map((documentId) => ({ documentId })) },
    },
  });
  await audit(user, "CREATE", "EmailMessage", msg.id, data.subject);
  // „Senden“ plant die Mail ein (#79), „Als Entwurf speichern“ lässt sie liegen
  const notice = fd.get("intent") === "draft" ? "draft" : await queueEmails(user.tenantId, [msg.id], user);
  revalidatePath("/", "layout");
  return { ok: true, notice };
}

/** Entwurf oder fehlgeschlagene Mail bearbeiten (#244), Speichern und Senden wie beim Anlegen. */
export async function updateEmail(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const fields = emailFields(fd);
  if ("error" in fields) return fields;
  const { data, docIds } = fields;
  const error = await updateEmailDraft(user, id, { ...data, cc: data.cc ?? null, bcc: data.bcc ?? null }, docIds);
  if (error) return { error };
  const notice = fd.get("intent") === "draft" ? "draft" : await queueEmails(user.tenantId, [id], user);
  revalidatePath("/", "layout");
  return { ok: true, notice };
}

/** Aus dem Postausgang sofort senden (auch geplante oder fehlgeschlagene Mails). */
export async function sendEmail(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  await prisma.emailMessage.updateMany({ where: { id, tenantId: user.tenantId, status: "GEPLANT" }, data: { status: "ENTWURF" } });
  await deliverEmail(user.tenantId, id, user);
  revalidatePath("/", "layout");
}

/** Geplante Mail anhalten (#79): zurück zum Entwurf, kein automatischer Versand. */
export async function holdEmail(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  await prisma.emailMessage.updateMany({ where: { id, tenantId: user.tenantId, status: "GEPLANT" }, data: { status: "ENTWURF", scheduledAt: null } });
  await audit(user, "UPDATE", "EmailMessage", id, "angehalten");
  revalidatePath("/", "layout");
}

/** Serien-Mail: Entwurf je Mieter oder Eigentümer eines Objekts. */
export async function bulkEmail(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const propertyId = String(fd.get("propertyId") ?? "");
  const audience = String(fd.get("audience") ?? "");
  const subject = String(fd.get("subject") ?? "").trim();
  const html = sanitizeMailHtml(String(fd.get("html") ?? ""));
  if (!propertyId || !subject || isEmptyHtml(html)) return { error: "Objekt, Betreff und Nachricht erforderlich." };

  const prop = await prisma.property.findFirst({
    where: { id: propertyId, tenantId: user.tenantId },
    select: { name: true },
  });
  const objektName = prop?.name ?? "";
  const currency = await getTenantCurrency(user.tenantId);
  const now = new Date();
  // {{mieter.anrede}} / {{eigentuemer.anrede}} nach Anrede und Begrüßungsform des Mandanten (#170)
  const t = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { greetingStyle: true, greetingCustom: true } });
  const greetOpts = { style: parseGreetingStyle(t?.greetingStyle), custom: t?.greetingCustom };

  // Empfänger mit Kontext einsammeln (dedupliziert je E-Mail); Einheit/Kaltmiete für die Platzhalter (#130).
  const recips = new Map<string, Record<string, string>>();
  if (audience === "EIGENTUEMER") {
    const owners = await prisma.owner.findMany({
      where: { tenantId: user.tenantId, unit: { building: { propertyId } } },
      include: { person: { select: { email: true, firstName: true, lastName: true, salutation: true } }, unit: { select: { label: true } } },
    });
    owners.forEach((o) => {
      if (o.person.email)
        recips.set(o.person.email, templateContext({ person: o.person, greeting: greeting([o.person], greetOpts), date: now, currency, lease: { unitLabel: o.unit.label, propertyName: objektName } }));
    });
  } else {
    const renters = await prisma.renter.findMany({
      // ältere Verträge zuerst, damit bei mehreren der aktuelle gewinnt
      where: { tenantId: user.tenantId, lease: { unit: { building: { propertyId } } } },
      include: { person: { select: { email: true, firstName: true, lastName: true, salutation: true } }, lease: { select: { rentCold: true, unit: { select: { label: true } } } } },
      orderBy: { lease: { startDate: "asc" } },
    });
    renters.forEach((r) => {
      if (r.person.email)
        recips.set(r.person.email, templateContext({
          person: r.person, greeting: greeting([r.person], greetOpts), date: now, currency,
          lease: { unitLabel: r.lease.unit.label, propertyName: objektName, rentCold: Number(r.lease.rentCold) },
        }));
    });
  }
  if (recips.size === 0) return { error: "Keine Empfänger mit E-Mail-Adresse gefunden." };

  // Optionale Dokumentanhänge (je Empfänger dieselben) — auf Mandant prüfen.
  const docIds = fd.getAll("documentIds").map(String).filter(Boolean);
  if (docIds.length) {
    const cnt = await prisma.document.count({ where: { tenantId: user.tenantId, id: { in: docIds } } });
    if (cnt !== docIds.length) return { error: "Dokument nicht gefunden." };
  }

  // Platzhalter je Empfänger füllen (Serienbrief).
  const rows = [...recips.entries()].map(([to, context]) => {
    return {
      tenantId: user.tenantId,
      toAddress: to,
      subject: renderTemplate(subject, context),
      // Platzhalter im HTML mit maskierten Werten füllen (Namen dürfen kein Markup einschleusen)
      ...(() => {
        const htmlCtx = Object.fromEntries(Object.entries(context).map(([k, v]) => [k, escapeHtml(v)]));
        const rendered = renderTemplate(html, htmlCtx);
        return { html: rendered, body: htmlToText(rendered) };
      })(),
      status: "ENTWURF" as const,
    };
  });

  // Nicht createMany: Anhänge sind eine verschachtelte Relation, daher je Mail.
  const ids: string[] = [];
  for (const row of rows) {
    const { id } = await prisma.emailMessage.create({
      data: {
        ...row,
        ...(docIds.length ? { attachments: { create: docIds.map((documentId) => ({ documentId })) } } : {}),
      },
      select: { id: true },
    });
    ids.push(id);
  }
  await audit(user, "CREATE", "EmailMessage", null, `Serien-Mail (${rows.length})`);
  const notice = await queueEmails(user.tenantId, ids, user);
  revalidatePath("/", "layout");
  return { ok: true, notice };
}

export async function deleteEmail(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const res = await prisma.emailMessage.deleteMany({ where: { id, tenantId: user.tenantId } });
  if (res.count > 0) await audit(user, "DELETE", "EmailMessage", id);
  revalidatePath("/", "layout");
}

/**
 * Wohnungsgeberbestätigung (#55) erzeugen, als Dokument am Mieter ablegen und per
 * E-Mail an die Mieter senden (landet wie jede Mail im Postausgang/Verlauf).
 */
export async function sendWohnungsgeber(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const opt = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
  const res = await wohnungsgeberPdf(user.tenantId, String(fd.get("leaseId") ?? ""), opt);
  if (!res) return { error: "Mietvertrag nicht gefunden" };
  const { lease, property } = res;
  const renters = lease.renters.filter((r) => r.person.email);
  if (renters.length === 0) return { error: "Kein Mieter mit E-Mail-Adresse hinterlegt" };

  const doc = await fileWohnungsgeber(user.tenantId, res);
  const text =
    `${await tenantGreeting(user.tenantId, renters.map((r) => r.person))},\n\nanbei erhalten Sie die Wohnungsgeberbestätigung für Ihre Wohnung ` +
    `${addressLine(buildingAddress(lease.unit.building))} (${lease.unit.label}). ` +
    `Bitte legen Sie sie bei der Anmeldung beim Bürgeramt vor.\n\nMit freundlichen Grüßen\n${property.tenant.name}`;
  const msg = await prisma.emailMessage.create({
    data: {
      tenantId: user.tenantId,
      toAddress: renters.map((r) => r.person.email!).join(", "),
      subject: "Ihre Wohnungsgeberbestätigung",
      body: text,
      html: textToHtml(text),
      status: "ENTWURF",
      attachments: { create: [{ documentId: doc.id }] },
    },
  });
  await audit(user, "CREATE", "EmailMessage", msg.id, "Wohnungsgeberbestätigung");
  const notice = await queueEmails(user.tenantId, [msg.id], user);
  revalidatePath("/", "layout");
  if (notice === "failed") {
    const sent = await prisma.emailMessage.findUnique({ where: { id: msg.id }, select: { error: true } });
    return { error: `Versand fehlgeschlagen: ${sent?.error ?? ""}` };
  }
  return { ok: true, notice };
}
