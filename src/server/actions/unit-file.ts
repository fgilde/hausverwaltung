"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { saveFile } from "@/lib/storage";
import { deleteDocumentStorage } from "@/lib/document-file";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import { MEASURE_KINDS, MEASURE_TAX, parseFeatures } from "@/lib/unit-file";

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
const unitOf = (tenantId: string, id: string) =>
  prisma.unit.findFirst({
    where: { id, tenantId },
    select: { id: true, building: { select: { propertyId: true } } },
  });

/** Ausstattung der Einheit speichern. */
export async function saveFeatures(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const unit = await unitOf(user.tenantId, str(fd.get("unitId")));
  if (!unit) return { error: "Einheit nicht gefunden" };
  const f = parseFeatures((k) =>
    fd.get(k) == null ? null : String(fd.get(k)),
  );
  if ("error" in f) return { error: String(f.error) };
  await prisma.unit.update({
    where: { id: unit.id },
    data: { features: f as Prisma.InputJsonValue },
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
  const unit = await unitOf(user.tenantId, str(fd.get("unitId")));
  if (!unit) return { error: "Einheit nicht gefunden" };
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
  };
  if (id) {
    const r = await prisma.unitMeasure.updateMany({
      where: { id, tenantId: user.tenantId, unitId: unit.id },
      data,
    });
    if (!r.count) return { error: "Nicht gefunden" };
  } else {
    await prisma.unitMeasure.create({
      data: { ...data, tenantId: user.tenantId, unitId: unit.id },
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
      include: { measureCost: true },
    });
    if (!p) return { error: "Buchung nicht gefunden" };
    if (p.direction !== "AUSGANG")
      return { error: "Nur Ausgänge können Kosten sein" };
    if (p.measureCost)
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
  const unit = await unitOf(user.tenantId, str(fd.get("unitId")));
  if (!unit) return { error: "Einheit nicht gefunden" };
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
      where: { id: measureId, tenantId: user.tenantId, unitId: unit.id },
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
        unitId: unit.id,
        category: "FOTO",
        coverPhoto: true,
      },
    })) > 0;
  for (const [i, f] of files.entries()) {
    await prisma.document.create({
      data: {
        tenantId: user.tenantId,
        propertyId: unit.building.propertyId,
        unitId: unit.id,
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

/** Titelbild setzen (genau eins je Einheit) bzw. „für Inserat“ umschalten. */
export async function updatePhoto(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const doc = await prisma.document.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId, category: "FOTO" },
  });
  if (!doc) return;
  if (fd.get("cover") === "1" && doc.unitId) {
    await prisma.$transaction([
      prisma.document.updateMany({
        where: {
          tenantId: user.tenantId,
          unitId: doc.unitId,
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
