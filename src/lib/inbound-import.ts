import type { DocumentCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";
import { readInvoice } from "@/lib/adapters/invoice-pdf";
import { queueOcr } from "@/lib/ocr";
import { flagBookedMatch } from "@/lib/invoice-match";

// Anhang einer eingegangenen Mail als Dokument übernehmen: per Klick (Kommunikation)
// oder automatisch nach einer Regel für den Absender (Belege per Mail).

export type AttachmentTarget = {
  name: string; category: DocumentCategory | string; propertyId?: string | null; unitId?: string | null; personId?: string | null;
};

/** Übernimmt einen Anhang als Dokument (E-Rechnung samt ZUGFeRD-PDF wird ausgelesen). null = schon übernommen/nicht gefunden. */
export async function importAttachment(tenantId: string, attachmentId: string, to: AttachmentTarget) {
  const att = await prisma.inboundEmailAttachment.findFirst({ where: { id: attachmentId, inboundEmail: { tenantId } } });
  if (!att || att.documentId) return null;
  const invoice = await readInvoice(await readFile(att.storageKey), att.mime, att.name, String(to.category));
  const doc = await prisma.document.create({
    data: {
      tenantId, name: to.name, category: to.category as DocumentCategory,
      propertyId: to.propertyId ?? null, unitId: to.unitId ?? null, personId: to.personId ?? null,
      mime: att.mime, size: att.size, storageKey: att.storageKey, ...invoice,
    },
  });
  await prisma.inboundEmailAttachment.update({ where: { id: att.id }, data: { documentId: doc.id } });
  queueOcr(tenantId, doc.id);
  if (doc.invoiceDue != null) await flagBookedMatch(tenantId, doc.id);
  return doc;
}

/** Passt eine Regel auf den Absender? „@firma.de“ bzw. „firma.de“ = ganze Domain (auch Subdomains), sonst genaue Adresse. */
export function senderMatches(rule: string, from: string): boolean {
  const r = rule.trim().toLowerCase();
  const f = from.trim().toLowerCase();
  if (!r || !f) return false;
  if (r.includes("@") && !r.startsWith("@")) return r === f;
  const domain = r.replace(/^@/, "");
  const host = f.split("@")[1] ?? "";
  return host === domain || host.endsWith(`.${domain}`);
}

/** Belege, die eine Regel automatisch übernimmt: PDFs und XML, keine Logos/Bilder. */
const isReceipt = (mime: string, name: string) => mime === "application/pdf" || /xml/.test(mime) || /\.(pdf|xml)$/i.test(name);

/** Wendet die Regeln auf eine eben gespeicherte Mail an; Anzahl übernommener Dokumente. */
export async function applyInboundRules(tenantId: string, inboundEmailId: string): Promise<number> {
  const mail = await prisma.inboundEmail.findFirst({
    where: { id: inboundEmailId, tenantId },
    select: { fromAddress: true, subject: true, receivedAt: true, attachments: { where: { documentId: null }, select: { id: true, name: true, mime: true } } },
  });
  if (!mail?.attachments.length) return 0;
  const rules = await prisma.inboundRule.findMany({ where: { tenantId, autoImport: true }, orderBy: { createdAt: "asc" } });
  const rule = rules.find((r) => senderMatches(r.sender, mail.fromAddress));
  if (!rule) return 0;
  let n = 0;
  for (const a of mail.attachments.filter((x) => isReceipt(x.mime, x.name))) {
    if (await importAttachment(tenantId, a.id, { name: a.name, category: rule.category, propertyId: rule.propertyId })) n++;
  }
  return n;
}
