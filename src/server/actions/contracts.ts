"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { parseAccountChoice } from "@/lib/cost-account";
import type { ActionState } from "@/lib/schemas";
import { CONTRACT_KINDS } from "@/lib/contracts";
import { recordBuildingError } from "@/lib/building-scope";

// Verträge mit Dienstleistern und Versorgern (Hausreinigung, Stadtwerke …): Stammdaten,
// Zahlungen, Unterlagen und Notizen. Versicherungen und Wartungsverträge bleiben eigene Datensätze.

const fail = (msg?: string): ActionState => ({ error: msg ?? "Ungültige Eingabe" });
const opt = z.string().trim().optional().transform((v) => v || null);
const optDate = opt.transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null)).refine((v) => v === null || !Number.isNaN(v.getTime()), "Ungültiges Datum");
const optInt = (min: number, max: number, msg: string) =>
  opt.transform((v) => (v ? Number(v) : null)).refine((v) => v === null || (Number.isInteger(v) && v >= min && v <= max), msg);

const contractSchema = z.object({
  id: opt,
  kind: z.enum(CONTRACT_KINDS),
  name: z.string().trim().min(1, "Bezeichnung fehlt"),
  propertyId: opt,
  buildingId: opt, // nur dieses Hauses (Objekt mit mehreren Häusern)
  contractorId: opt,
  customerNo: opt,
  contractNo: opt,
  iban: opt.transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : null)),
  amount: opt.transform((v) => (v ? Number(v.replace(",", ".")) : null)).refine((v) => v === null || Number.isFinite(v), "Ungültiger Betrag"),
  interval: optInt(1, 120, "Intervall in Monaten 1–120"),
  startDate: optDate,
  endDate: optDate,
  noticeMonths: optInt(0, 120, "Kündigungsfrist in Monaten 0–120"),
  accountChoice: opt,
  note: opt,
  active: z.string().optional().transform((v) => v !== "false"),
});

export async function saveContract(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = contractSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, ...data } = r.data;
  if (data.startDate && data.endDate && data.endDate < data.startDate) return fail("Ende liegt vor Beginn");
  if (data.propertyId && !(await prisma.property.findFirst({ where: { id: data.propertyId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Objekt nicht gefunden");
  const buildingError = await recordBuildingError(user.tenantId, data.propertyId, data.buildingId);
  if (buildingError) return fail(buildingError);
  if (data.contractorId && !(await prisma.contractor.findFirst({ where: { id: data.contractorId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Dienstleister nicht gefunden");
  if (data.accountChoice && !parseAccountChoice(data.accountChoice)) return fail("Konto nicht gefunden");
  if (id) {
    const n = await prisma.contract.updateMany({ where: { id, tenantId: user.tenantId }, data });
    if (!n.count) return fail("Vertrag nicht gefunden");
  } else {
    await prisma.contract.create({ data: { ...data, tenantId: user.tenantId } });
  }
  await audit(user, id ? "UPDATE" : "CREATE", "Contract", id ?? null, data.name);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Vertrag löschen: Zahlungen, Regeln, Dokumente und Notizen bleiben, nur die Verknüpfung entfällt. */
export async function deleteContract(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const n = await prisma.contract.deleteMany({ where: { id, tenantId: user.tenantId } });
  if (n.count) await audit(user, "DELETE", "Contract", id);
  revalidatePath("/", "layout");
}

/** Bankumsatz nachträglich einem Vertrag zuordnen bzw. lösen (contractId leer). */
export async function linkPaymentToContract(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const paymentId = String(fd.get("paymentId") ?? "");
  const contractId = String(fd.get("contractId") ?? "") || null;
  if (contractId && !(await prisma.contract.findFirst({ where: { id: contractId, tenantId: user.tenantId }, select: { id: true } }))) return;
  await prisma.payment.updateMany({ where: { id: paymentId, tenantId: user.tenantId }, data: { contractId } });
  revalidatePath("/", "layout");
}
