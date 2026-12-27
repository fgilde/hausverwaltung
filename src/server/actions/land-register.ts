"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { acquisitionSchema, landParcelSchema, landRegisterEntrySchema, type ActionState } from "@/lib/schemas";

// Grundbuch (Flurstücke, Abteilung II/III) und Erwerb eines Objekts – Hausakte.

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

async function ownProperty(tenantId: string, propertyId: string) {
  return (await prisma.property.count({ where: { id: propertyId, tenantId } })) > 0;
}
async function ownDocument(tenantId: string, documentId: string | null | undefined) {
  return !documentId || (await prisma.document.count({ where: { id: documentId, tenantId } })) > 0;
}

/** Flurstück anlegen oder ändern (id gesetzt). */
export async function saveLandParcel(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = landParcelSchema.safeParse(form(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  if (!(await ownProperty(user.tenantId, r.data.propertyId))) return { error: "Objekt nicht gefunden" };
  const id = str(fd.get("id"));
  if (id) {
    const u = await prisma.landParcel.updateMany({ where: { id, tenantId: user.tenantId }, data: r.data });
    if (!u.count) return { error: "Flurstück nicht gefunden" };
  } else {
    const c = await prisma.landParcel.create({ data: { ...r.data, tenantId: user.tenantId } });
    await audit(user, "CREATE", "LandParcel", c.id, [r.data.gemarkung, r.data.flur, r.data.parcel].filter(Boolean).join(" "));
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteLandParcel(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.landParcel.deleteMany({ where: { id: str(fd.get("id")), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

/** Eintrag in Abteilung II/III anlegen oder ändern. */
export async function saveLandRegisterEntry(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = landRegisterEntrySchema.safeParse(form(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  if (!(await ownProperty(user.tenantId, r.data.propertyId))) return { error: "Objekt nicht gefunden" };
  if (!(await ownDocument(user.tenantId, r.data.documentId))) return { error: "Dokument nicht gefunden" };
  const id = str(fd.get("id"));
  if (id) {
    const u = await prisma.landRegisterEntry.updateMany({ where: { id, tenantId: user.tenantId }, data: r.data });
    if (!u.count) return { error: "Eintrag nicht gefunden" };
  } else {
    const c = await prisma.landRegisterEntry.create({ data: { ...r.data, tenantId: user.tenantId } });
    await audit(user, "CREATE", "LandRegisterEntry", c.id, `${r.data.section} ${r.data.kind}`);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteLandRegisterEntry(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.landRegisterEntry.deleteMany({ where: { id: str(fd.get("id")), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

/** Erwerb speichern (je Objekt ein Datensatz). */
export async function saveAcquisition(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = acquisitionSchema.safeParse(form(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  const { propertyId, ...data } = r.data;
  if (!(await ownProperty(user.tenantId, propertyId))) return { error: "Objekt nicht gefunden" };
  if (!(await ownDocument(user.tenantId, data.documentId))) return { error: "Dokument nicht gefunden" };
  await prisma.propertyAcquisition.upsert({
    where: { propertyId },
    create: { ...data, propertyId, tenantId: user.tenantId },
    update: data,
  });
  revalidatePath("/", "layout");
  return { ok: true };
}
