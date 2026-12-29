"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { annuityFromInitialRepayment, loanYear } from "@/lib/loan";
import type { ActionState } from "@/lib/schemas";
import { ACQUISITION_KINDS } from "@/lib/acquisition-costs";

const fail = (msg?: string): ActionState => ({ error: msg ?? "Ungültige Eingabe" });
const done = (): ActionState => {
  revalidatePath("/", "layout");
  return { ok: true };
};
// Leeres Feld = null (löschen), Komma als Dezimaltrenner erlaubt
const num = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? Number(v.replace(/\./g, v.includes(",") ? "" : ".").replace(",", ".")) : null))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0), "Ungültige Zahl");
const dateOrNull = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? new Date(v) : null));

// Kaufnebenkosten stehen als Einzelposten (AcquisitionCost), nicht mehr im Summenfeld
const purchaseSchema = z.object({
  propertyId: z.string().min(1),
  purchasePrice: num,
  purchaseDate: dateOrNull,
  buildingSharePct: num.refine((v) => v === null || v <= 100, "Gebäudeanteil 0–100 %"),
});

export async function updatePurchase(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = purchaseSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { propertyId, ...data } = r.data;
  const n = await prisma.property.updateMany({ where: { id: propertyId, tenantId: user.tenantId }, data });
  return n.count ? done() : fail("Objekt nicht gefunden");
}

const loanSchema = z.object({
  id: z.string().optional(),
  propertyId: z.string().min(1),
  lender: z.string().trim().min(1),
  amount: num.refine((v) => v != null && v > 0, "Darlehensbetrag fehlt"),
  interestRate: num.refine((v) => v != null, "Zinssatz fehlt"),
  monthlyPayment: num,
  initialRepayment: num, // alternativ: anfängliche Tilgung % → Rate
  startDate: z.coerce.date(),
  fixedUntil: dateOrNull,
  note: z.string().trim().optional().transform((v) => v || null),
});

export async function saveLoan(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = loanSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, initialRepayment, monthlyPayment, ...rest } = r.data;
  const amount = rest.amount!;
  const rate = rest.interestRate!;
  const payment = monthlyPayment ?? (initialRepayment != null ? annuityFromInitialRepayment(amount, rate, initialRepayment) : 0);
  const data = { ...rest, amount, interestRate: rate, monthlyPayment: payment };
  // Rate muss den Zins decken (sonst wächst die Schuld)
  try {
    loanYear(data, data.startDate.getUTCFullYear() + 1);
  } catch {
    return fail("Die Rate deckt den Zins nicht");
  }
  if (!(await prisma.property.findFirst({ where: { id: data.propertyId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Objekt nicht gefunden");
  if (id) {
    const n = await prisma.loan.updateMany({ where: { id, tenantId: user.tenantId }, data });
    if (!n.count) return fail("Darlehen nicht gefunden");
  } else {
    await prisma.loan.create({ data: { ...data, tenantId: user.tenantId } });
  }
  return done();
}

const acquisitionSchema = z.object({
  id: z.string().optional(),
  propertyId: z.string().min(1),
  kind: z.enum(ACQUISITION_KINDS),
  date: z.coerce.date().optional(),
  amount: num,
  note: z.string().trim().optional().transform((v) => v || null),
});

/**
 * Erwerbsnebenkosten anlegen oder ändern. Bei einem aus der Bank gebuchten Posten bleiben Betrag und
 * Datum die der Zahlung; Art, Objekt und Notiz lassen sich ändern.
 */
export async function saveAcquisitionCost(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = acquisitionSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, propertyId, kind, date, amount, note } = r.data;
  if (!(await prisma.property.findFirst({ where: { id: propertyId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Objekt nicht gefunden");
  if (id) {
    const cur = await prisma.acquisitionCost.findFirst({ where: { id, tenantId: user.tenantId }, select: { paymentId: true } });
    if (!cur) return fail("Posten nicht gefunden");
    const fromBank = !!cur.paymentId;
    if (!fromBank && (!date || isNaN(+date) || amount == null || amount <= 0)) return fail("Datum und Betrag angeben");
    await prisma.acquisitionCost.update({ where: { id }, data: { propertyId, kind, note, ...(fromBank ? {} : { date: date!, amount: amount! }) } });
  } else {
    if (!date || isNaN(+date) || amount == null || amount <= 0) return fail("Datum und Betrag angeben");
    await prisma.acquisitionCost.create({ data: { tenantId: user.tenantId, propertyId, kind, date, amount, note } });
  }
  return done();
}

/** Posten löschen; eine zugeordnete Bankzahlung ist danach wieder offen in „Umsätze prüfen“. */
export async function deleteAcquisitionCost(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const cur = await prisma.acquisitionCost.findFirst({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId }, select: { id: true, paymentId: true } });
  if (cur) {
    await prisma.$transaction([
      prisma.acquisitionCost.delete({ where: { id: cur.id } }),
      ...(cur.paymentId ? [prisma.payment.update({ where: { id: cur.paymentId }, data: { reviewedAt: null, skippedAt: null } })] : []),
    ]);
  }
  revalidatePath("/", "layout");
}

export async function deleteLoan(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.loan.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}
