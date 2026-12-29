"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { formBuilding } from "@/server/building-form";
import { DocumentFileError, deleteDocumentStorage, replaceDocumentFile } from "@/lib/document-file";
import { ocrDocument, OcrError, queueOcr } from "@/lib/ocr";
import { requireWriter } from "@/lib/rbac";
import { saveFile } from "@/lib/storage";
import { invoiceCurrency, isEInvoice, parseEInvoice } from "@/lib/adapters/erechnung";
import { documentEditSchema, type ActionState } from "@/lib/schemas";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/upload-limit";
import { resolveDocumentLink } from "@/server/document-links";

export async function uploadDocument(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Keine Datei" };
  if (file.size > MAX_UPLOAD_BYTES) return { error: `Datei zu groß (max. ${MAX_UPLOAD_MB} MB)` };

  const category = String(fd.get("category") ?? "SONSTIGES");
  const name = String(fd.get("name") ?? "").trim() || file.name;
  const propertyId = String(fd.get("propertyId") ?? "") || null;
  const unitId = String(fd.get("unitId") ?? "") || null;
  const personId = String(fd.get("personId") ?? "") || null;

  if (propertyId) {
    const prop = await prisma.property.findFirst({ where: { id: propertyId, tenantId: user.tenantId }, select: { id: true } });
    if (!prop) return { error: "Objekt nicht gefunden" };
  }
  if (unitId) {
    const u = await prisma.unit.findFirst({ where: { id: unitId, tenantId: user.tenantId }, select: { id: true } });
    if (!u) return { error: "Einheit nicht gefunden" };
  }
  if (personId) {
    const pn = await prisma.person.findFirst({ where: { id: personId, tenantId: user.tenantId }, select: { id: true } });
    if (!pn) return { error: "Person nicht gefunden" };
  }

  const building = await formBuilding(user.tenantId, fd, propertyId, unitId);
  if ("error" in building) return { error: building.error };

  // Vorgang (#99): Mietvertrag, Ticket, Wartungsvertrag, Versicherung, Kostenposition
  const link = await resolveDocumentLink(user.tenantId, fd.get("link"));
  if (!link.data) return { error: link.error };

  const buffer = Buffer.from(await file.arrayBuffer());
  const storageKey = await saveFile(buffer, file.name);
  const eInvoice = isEInvoice(file.type, file.name) || category === "ERECHNUNG";

  // E-Rechnung automatisch auslesen (nur XML-Syntaxen; PDF/A-3-Einbettung = Ceiling).
  const parsed = eInvoice ? parseEInvoice(buffer, file.type) : null;

  const doc = await prisma.document.create({
    data: {
      tenantId: user.tenantId,
      propertyId,
      unitId,
      personId,
      ...building.data,
      ...link.data,
      name,
      category: category as never,
      mime: file.type || "application/octet-stream",
      size: file.size,
      storageKey,
      eInvoice,
      invoiceNo: parsed?.invoiceNumber ?? null,
      invoiceTotal: parsed?.total ?? null,
      invoiceCurrency: invoiceCurrency(parsed),
    },
  });
  // Gescannte PDF im Hintergrund erkennen (#148)
  queueOcr(user.tenantId, doc.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateDocument(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = documentEditSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  const { name, category, propertyId, unitId, personId } = r.data;

  const doc = await prisma.document.findFirst({ where: { id, tenantId: user.tenantId } });
  if (!doc) return { error: "Dokument nicht gefunden" };

  // Zuordnungen müssen zum Mandanten gehören.
  if (propertyId && !(await prisma.property.findFirst({ where: { id: propertyId, tenantId: user.tenantId }, select: { id: true } })))
    return { error: "Objekt nicht gefunden" };
  if (unitId && !(await prisma.unit.findFirst({ where: { id: unitId, tenantId: user.tenantId }, select: { id: true } })))
    return { error: "Einheit nicht gefunden" };
  if (personId && !(await prisma.person.findFirst({ where: { id: personId, tenantId: user.tenantId }, select: { id: true } })))
    return { error: "Person nicht gefunden" };
  const building = await formBuilding(user.tenantId, fd, propertyId, unitId);
  if ("error" in building) return { error: building.error };
  // Vorgang nur ändern, wenn das Formular ihn mitschickt (#99)
  const link = fd.has("link") ? await resolveDocumentLink(user.tenantId, fd.get("link")) : { data: {}, error: undefined };
  if (!link.data) return { error: link.error };

  // Zusätzlich zuordnen: neuer Datensatz auf dieselbe Datei, das Original bleibt unverändert
  if (fd.get("intent") === "copy") {
    const text = await prisma.document.findUnique({ where: { id: doc.id }, select: { content: true } });
    await prisma.document.create({
      data: {
        tenantId: user.tenantId,
        name,
        category: category as never,
        propertyId: propertyId ?? null,
        unitId: unitId ?? null,
        personId: personId ?? null,
        buildingId: building.data.buildingId ?? (unitId ? null : doc.buildingId),
        ...link.data,
        mime: doc.mime,
        size: doc.size,
        storageKey: doc.storageKey,
        eInvoice: doc.eInvoice,
        invoiceNo: doc.invoiceNo,
        invoiceCurrency: doc.invoiceCurrency,
        invoiceTotal: doc.invoiceTotal,
        ocrAt: doc.ocrAt,
        content: text?.content ?? null,
        contentAt: doc.contentAt,
      },
    });
    revalidatePath("/", "layout");
    return { ok: true };
  }

  // Datei ersetzen (#148), z. B. durch eine OCR-Fassung: id und Verknüpfungen bleiben
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    try {
      await replaceDocumentFile(user.tenantId, doc.id, Buffer.from(await file.arrayBuffer()), { name: file.name, mime: file.type });
    } catch (e) {
      if (e instanceof DocumentFileError) return { error: e.message };
      throw e;
    }
  }

  await prisma.document.update({
    where: { id: doc.id },
    data: {
      name,
      category: category as never,
      propertyId: propertyId ?? null,
      unitId: unitId ?? null,
      ...building.data,
      personId: personId ?? null,
      ...link.data,
    },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteDocument(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const doc = await prisma.document.findFirst({ where: { id, tenantId: user.tenantId } });
  if (doc) {
    await prisma.document.delete({ where: { id: doc.id } });
    await deleteDocumentStorage(doc.storageKey);
  }
  revalidatePath("/", "layout");
}

/** Texterkennung (#148) für eine gespeicherte PDF; info = Seitenzahl. */
export async function ocrDocumentAction(id: string): Promise<ActionState> {
  const user = await requireWriter();
  try {
    const r = await ocrDocument(user.tenantId, id);
    if (!r) return { error: "Dokument nicht gefunden" };
    revalidatePath("/", "layout");
    return { ok: true, info: String(r.pages) };
  } catch (e) {
    if (e instanceof OcrError || e instanceof DocumentFileError) return { error: e.message };
    throw e;
  }
}
