import path from "node:path";
import { prisma } from "@/lib/prisma";
import { deleteFile, readFile, saveFile } from "@/lib/storage";
import { invoiceCurrency, isEInvoice, parseEInvoice } from "@/lib/adapters/erechnung";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/upload-limit";

export class DocumentFileError extends Error {}

/**
 * Datei eines Dokuments löschen, außer ein Mail-Anhang (#50) oder ein weiteres Dokument
 * (mehrfach zugeordnet) nutzt sie noch. Erst nach dem Löschen bzw. Umhängen des Datensatzes aufrufen.
 */
export async function deleteDocumentStorage(storageKey: string): Promise<void> {
  if (await prisma.inboundEmailAttachment.count({ where: { storageKey } })) return;
  if (await prisma.document.count({ where: { storageKey } })) return;
  await deleteFile(storageKey);
}

/** Gespeicherte Datei eines Dokuments mit Downloadnamen (Endung aus dem Storage-Key, falls sie im Namen fehlt). null = nicht gefunden. */
export async function documentFile(tenantId: string, id: string) {
  const d = await prisma.document.findFirst({ where: { id, tenantId }, select: { name: true, mime: true, storageKey: true } });
  if (!d) return null;
  const ext = path.extname(d.storageKey);
  return { data: await readFile(d.storageKey), mime: d.mime, filename: ext && !path.extname(d.name) ? d.name + ext : d.name };
}

/**
 * Datei eines Dokuments ersetzen (#148), z. B. durch eine OCR-Fassung: id, Kategorie und alle
 * Verknüpfungen bleiben, die alte Datei wird gelöscht. null = nicht gefunden (anderer Mandant).
 */
export async function replaceDocumentFile(tenantId: string, id: string, data: Buffer, o: { name?: string | null; mime?: string | null } = {}) {
  if (data.length === 0) throw new DocumentFileError("Leerer Inhalt");
  if (data.length > MAX_UPLOAD_BYTES) throw new DocumentFileError(`Datei zu groß (max. ${MAX_UPLOAD_MB} MB)`);
  const d = await prisma.document.findFirst({ where: { id, tenantId }, select: { name: true, mime: true, category: true, storageKey: true } });
  if (!d) return null;
  const name = o.name?.trim() || d.name;
  const mime = o.mime?.trim() || d.mime;
  const storageKey = await saveFile(data, path.extname(name) ? name : d.storageKey);
  const eInvoice = isEInvoice(mime, name) || d.category === "ERECHNUNG";
  const parsed = eInvoice ? parseEInvoice(data, mime) : null;
  const doc = await prisma.document.update({
    where: { id },
    data: {
      name, mime, size: data.length, storageKey, eInvoice, ocrAt: null, content: null, contentAt: null, // neu lesen (#157)
      invoiceNo: parsed?.invoiceNumber ?? null, invoiceTotal: parsed?.total ?? null, invoiceCurrency: invoiceCurrency(parsed),
    },
    select: { id: true, name: true, mime: true, size: true },
  });
  await deleteDocumentStorage(d.storageKey);
  return doc;
}
