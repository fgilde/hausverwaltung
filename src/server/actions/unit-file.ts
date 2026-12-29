"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { saveFile } from "@/lib/storage";
import { deleteDocumentStorage } from "@/lib/document-file";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import { MEASURE_KINDS, MEASURE_TAX, parseFeatures } from "@/lib/unit-file";
import { LOCATIONS } from "@/lib/rent-index";
import { buildingInProperty } from "@/lib/building-scope";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const day = (v: FormDataEntryValue | null) => {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(+d) ? null : d;
};
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}
/** Akte einer Einheit (unitId) oder des Hauses (propertyId, Hausakte; mit buildingId nur dieses Gebäudes). */
type Scope = { unitId: string | null; propertyId: string; buildingId: string | null };
async function scopeOf(tenantId: string, fd: FormData): Promise<Scope | null> {
  const unitId = str(fd.get("unitId"));
  if (unitId) {
    const u = await prisma.unit.findFirst({
      where: { id: unitId, tenantId },
      select: { id: true, building: { select: { propertyId: true } } },
    });
    return u ? { unitId: u.id, propertyId: u.building.propertyId, buildingId: null } : null;
  }
  const p = await prisma.property.findFirst({
    where: { id: str(fd.get("propertyId")), tenantId },
    select: { id: true },
  });
  if (!p) return null;
  // Gebäude muss zum Objekt gehören
  const buildingId = str(fd.get("buildingId")) || null;
  if (buildingId && !(await buildingInProperty(tenantId, p.id, buildingId))) return null;
  return { unitId: null, propertyId: p.id, buildingId };
}

/** Ausstattung der Einheit bzw. des Hauses speichern (am Haus auch die Wohnlage). */
export async function saveFeatures(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const scope = await scopeOf(user.tenantId, fd);
  if (!scope) return { error: "Nicht gefunden" };
  const f = parseFeatures((k) =>
    fd.get(k) == null ? null : String(fd.get(k)),
  );
  if ("error" in f) return { error: String(f.error) };
  if (scope.unitId) {
    await prisma.unit.update({
      where: { id: scope.unitId },
      data: { features: f as Prisma.InputJsonValue },
    });
    return done();
  }
  // Hausakte eines Gebäudes: eigene Ausstattung und Energieausweis; die Wohnlage bleibt am Objekt
  if (scope.buildingId) {
    await prisma.building.update({ where: { id: scope.buildingId }, data: { features: f as Prisma.InputJsonValue } });
    return done();
  }
  const wohnlage = str(fd.get("wohnlage"));
  if (wohnlage && !(LOCATIONS as readonly string[]).includes(wohnlage))
    return { error: "Ungültige Wohnlage" };
  await prisma.property.update({
    where: { id: scope.propertyId },
    data: { features: f as Prisma.InputJsonValue, wohnlage: wohnlage || null },
  });
  return done();
}

/** Maßnahme anlegen oder ändern. */
export async function saveMeasure(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const scope = await scopeOf(user.tenantId, fd);
  if (!scope) return { error: "Nicht gefunden" };
  const title = str(fd.get("title")).slice(0, 200);
  const kind = str(fd.get("kind"));
  const tax = str(fd.get("tax")) || "SOFORT";
  const startDate = day(fd.get("startDate"));
  const endDate = str(fd.get("endDate")) ? day(fd.get("endDate")) : null;
  if (!title || !startDate) return { error: "Titel und Beginn sind Pflicht" };
  if (
    !(MEASURE_KINDS as readonly string[]).includes(kind) ||
    !(MEASURE_TAX as readonly string[]).includes(tax)
  )
    return { error: "Ungültige Auswahl" };
  if (str(fd.get("endDate")) && !endDate)
    return { error: "Ungültiges Enddatum" };
  if (endDate && endDate < startDate)
    return { error: "Ende liegt vor dem Beginn" };
  const spread = tax === "VERTEILT" ? Number(str(fd.get("spreadYears"))) : null;
  if (
    tax === "VERTEILT" &&
    !(Number.isInteger(spread) && spread! >= 2 && spread! <= 5)
  )
    return { error: "Verteilung auf 2 bis 5 Jahre (§ 82b EStDV)" };
  const contractorId = str(fd.get("contractorId")) || null;
  const ticketId = str(fd.get("ticketId")) || null;
  if (
    contractorId &&
    !(await prisma.contractor.findFirst({
      where: { id: contractorId, tenantId: user.tenantId },
    }))
  )
    return { error: "Handwerker nicht gefunden" };
  if (
    ticketId &&
    !(await prisma.ticket.findFirst({
      where: { id: ticketId, tenantId: user.tenantId },
    }))
  )
    return { error: "Ticket nicht gefunden" };
  const data = {
    title,
    kind: kind as (typeof MEASURE_KINDS)[number],
    component: str(fd.get("component")).slice(0, 100) || null,
    startDate,
    endDate,
    contractorId,
    ticketId,
    tax: tax as (typeof MEASURE_TAX)[number],
    spreadYears: spread,
    modernization: fd.get("modernization") === "1",
    note: str(fd.get("note")) || null,
    // Maßnahme am Haus: Gebäude (Objekt mit mehreren Häusern); Maßnahmen einer Wohnung gehören zu deren Haus
    ...(scope.unitId ? {} : { buildingId: scope.buildingId }),
  };
  if (id) {
    const r = await prisma.unitMeasure.updateMany({
      where: { id, tenantId: user.tenantId, unitId: scope.unitId, propertyId: scope.propertyId },
      data,
    });
    if (!r.count) return { error: "Nicht gefunden" };
  } else {
    await prisma.unitMeasure.create({
      data: { ...data, tenantId: user.tenantId, unitId: scope.unitId, propertyId: scope.propertyId },
    });
  }
  return done();
}

export async function deleteMeasure(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.unitMeasure.deleteMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}

/** Kosten zu einer Maßnahme: aus einer Bankbuchung (Ausgang, Betrag übernommen) oder manuell. */
export async function addMeasureCost(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const m = await prisma.unitMeasure.findFirst({
    where: { id: str(fd.get("measureId")), tenantId: user.tenantId },
  });
  if (!m) return { error: "Maßnahme nicht gefunden" };
  const paymentId = str(fd.get("paymentId"));
  if (paymentId) {
    const p = await prisma.payment.findFirst({
      where: { id: paymentId, tenantId: user.tenantId },
      include: { measureCosts: { select: { id: true } }, costEntry: { select: { id: true } }, partnerEntry: { select: { id: true } }, _count: { select: { costBookings: true } } },
    });
    if (!p) return { error: "Buchung nicht gefunden" };
    if (p.direction !== "AUSGANG")
      return { error: "Nur Ausgänge können Kosten sein" };
    if (p.measureCosts.length)
      return { error: "Die Buchung ist schon einer Maßnahme zugeordnet" };
    await prisma.measureCost.create({
      data: {
        tenantId: user.tenantId,
        measureId: m.id,
        date: p.date,
        amount: p.amount,
        note: str(fd.get("note")) || p.counterparty || p.reference || null,
        paymentId: p.id,
      },
    });
    // noch nicht als Kosten gebucht: im Assistenten offen halten, sonst fehlt der Betrag in Anlage V und Abrechnung
    if (!p.costEntry && !p._count.costBookings && !p.partnerEntry && !p.transferAccountId)
      await prisma.payment.update({ where: { id: p.id }, data: { reviewedAt: null, skippedAt: null } });
    return done();
  }
  const amount = parseDecimal(str(fd.get("amount")));
  const date = day(fd.get("date"));
  if (!(amount > 0) || !date)
    return { error: "Betrag und Datum oder eine Bankbuchung angeben" };
  await prisma.measureCost.create({
    data: {
      tenantId: user.tenantId,
      measureId: m.id,
      date,
      amount: Math.round(amount * 100) / 100,
      note: str(fd.get("note")) || null,
    },
  });
  return done();
}

/** Datierter Kommentar zum Verlauf einer Maßnahme. */
export async function addMeasureComment(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const text = str(fd.get("text")).slice(0, 5000);
  const at = day(fd.get("date"));
  if (!text || !at) return { error: "Datum und Text sind Pflicht" };
  const m = await prisma.unitMeasure.findFirst({ where: { id: str(fd.get("measureId")), tenantId: user.tenantId }, select: { id: true } });
  if (!m) return { error: "Nicht gefunden" };
  await prisma.measureComment.create({ data: { tenantId: user.tenantId, measureId: m.id, date: at, text, authorName: user.name || null } });
  return done();
}

export async function deleteMeasureComment(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.measureComment.deleteMany({ where: { id: str(fd.get("id")), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

export async function deleteMeasureCost(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.measureCost.deleteMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}

const IMAGE = /^image\/(jpeg|png|webp|gif|heic|heif)$/;
const PLAN = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/;

/** Fotos hochladen (mehrere): Kategorie Foto an der Einheit, optional Raum, Maßnahme und vorher/nachher. */
export async function uploadUnitPhotos(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  // Grundrisse: gleicher Upload, Kategorie GRUNDRISS, auch PDF
  const plan = fd.get("kind") === "GRUNDRISS";
  const scope = await scopeOf(user.tenantId, fd);
  if (!scope) return { error: "Nicht gefunden" };
  const files = fd
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Bitte Fotos wählen" };
  if (files.length > 30) return { error: "Höchstens 30 Fotos auf einmal" };
  for (const f of files)
    if (!(plan ? PLAN : IMAGE).test(f.type) || f.size > 20_000_000)
      return {
        error: `${f.name}: ${plan ? "nur Bilder oder PDF" : "nur Bilder"} bis 20 MB`,
      };
  const measureId = str(fd.get("measureId")) || null;
  if (
    measureId &&
    !(await prisma.unitMeasure.findFirst({
      where: { id: measureId, tenantId: user.tenantId, unitId: scope.unitId, propertyId: scope.propertyId },
    }))
  )
    return { error: "Maßnahme nicht gefunden" };
  const phase = ["VORHER", "NACHHER"].includes(str(fd.get("photoPhase")))
    ? str(fd.get("photoPhase"))
    : null;
  const takenAt = day(fd.get("takenAt"));
  const hasCover =
    (await prisma.document.count({
      where: {
        tenantId: user.tenantId,
        propertyId: scope.propertyId,
        unitId: scope.unitId,
        ...(scope.unitId ? {} : { buildingId: scope.buildingId }),
        category: "FOTO",
        coverPhoto: true,
      },
    })) > 0;
  for (const [i, f] of files.entries()) {
    await prisma.document.create({
      data: {
        tenantId: user.tenantId,
        propertyId: scope.propertyId,
        unitId: scope.unitId,
        buildingId: scope.unitId ? null : scope.buildingId,
        measureId,
        category: plan ? "GRUNDRISS" : "FOTO",
        name: f.name.slice(0, 200),
        mime: f.type,
        size: f.size,
        storageKey: await saveFile(Buffer.from(await f.arrayBuffer()), f.name),
        photoRoom: str(fd.get("photoRoom")).slice(0, 80) || null,
        photoPhase: phase,
        photoTakenAt: takenAt,
        coverPhoto: !plan && !hasCover && i === 0, // erstes Foto wird Titelbild, wenn es noch keins gibt
        forListing: fd.get("forListing") === "1",
      },
    });
  }
  return done();
}

const MEASURE_FILE_KINDS = ["FOTO", "RECHNUNG", "ANGEBOT", "SONSTIGES"] as const;

/** Fotos, Rechnungen und andere Dateien direkt an eine Maßnahme hängen; Wohnung und Objekt kommen von der Maßnahme. */
export async function addMeasureFiles(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const category = MEASURE_FILE_KINDS.find((k) => k === str(fd.get("category")));
  if (!category) return { error: "Ungültige Auswahl" };
  const m = await prisma.unitMeasure.findFirst({ where: { id: str(fd.get("measureId")), tenantId: user.tenantId }, select: { id: true, unitId: true, propertyId: true, buildingId: true } });
  if (!m) return { error: "Maßnahme nicht gefunden" };
  const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "Bitte Dateien wählen" };
  if (files.length > 30) return { error: "Höchstens 30 Dateien auf einmal" };
  const photo = category === "FOTO";
  for (const f of files)
    if (!(photo ? IMAGE : PLAN).test(f.type) || f.size > 20_000_000) return { error: `${f.name}: ${photo ? "nur Bilder" : "nur Bilder oder PDF"} bis 20 MB` };
  const phase = str(fd.get("photoPhase"));
  for (const f of files)
    await prisma.document.create({
      data: {
        tenantId: user.tenantId, propertyId: m.propertyId, unitId: m.unitId, buildingId: m.buildingId, measureId: m.id, category,
        name: f.name.slice(0, 200), mime: f.type, size: f.size, storageKey: await saveFile(Buffer.from(await f.arrayBuffer()), f.name),
        photoPhase: photo && ["VORHER", "NACHHER"].includes(phase) ? phase : null,
      },
    });
  return done();
}

/** Titelbild setzen (genau eins je Einheit) bzw. „für Inserat“ umschalten. */
export async function updatePhoto(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const doc = await prisma.document.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId, category: "FOTO" },
  });
  if (!doc) return;
  if (fd.get("cover") === "1" && (doc.unitId || doc.propertyId)) {
    await prisma.$transaction([
      prisma.document.updateMany({
        where: {
          tenantId: user.tenantId,
          ...(doc.unitId ? { unitId: doc.unitId } : { propertyId: doc.propertyId, unitId: null, buildingId: doc.buildingId }),
          category: "FOTO",
        },
        data: { coverPhoto: false },
      }),
      prisma.document.update({
        where: { id: doc.id },
        data: { coverPhoto: true },
      }),
    ]);
  }
  if (fd.get("listing") != null)
    await prisma.document.update({
      where: { id: doc.id },
      data: { forListing: fd.get("listing") === "1" },
    });
  revalidatePath("/", "layout");
}

export async function deletePhoto(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const doc = await prisma.document.findFirst({
    where: {
      id: str(fd.get("id")),
      tenantId: user.tenantId,
      category: { in: ["FOTO", "GRUNDRISS"] },
    },
  });
  if (!doc) return;
  await prisma.document.delete({ where: { id: doc.id } });
  await deleteDocumentStorage(doc.storageKey);
  revalidatePath("/", "layout");
}

/** Inseratstext speichern; „Neu erzeugen“ (intent=reset) oder leerer Text = wieder aus den Stammdaten. */
export async function saveListingText(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const unit = await prisma.unit.findFirst({ where: { id: str(fd.get("unitId")), tenantId: user.tenantId }, select: { id: true } });
  if (!unit) return { error: "Nicht gefunden" };
  const text = fd.get("intent") === "reset" ? "" : String(fd.get("listingText") ?? "").replace(/\r\n/g, "\n").trim();
  await prisma.unit.update({ where: { id: unit.id }, data: { listingText: text || null } });
  return done();
}
