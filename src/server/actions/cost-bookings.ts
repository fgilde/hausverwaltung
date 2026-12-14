"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import { syncCostAmount } from "@/lib/cost-booking-db";

// Einzelbuchungen einer Kostenposition (#204) anlegen und löschen.

const bookingSchema = z.object({
  costEntryId: z.string().min(1),
  date: z.coerce.date({ message: "Datum fehlt" }),
  amount: z.string().transform((v) => parseDecimal(v)).refine((v) => Number.isFinite(v) && v !== 0, "Betrag fehlt"),
  text: z.string().trim().optional().transform((v) => v || null),
});

export async function addCostBooking(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = bookingSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  const cost = await prisma.costEntry.findFirst({ where: { id: r.data.costEntryId, tenantId: user.tenantId }, select: { id: true } });
  if (!cost) return { error: "Kostenposition nicht gefunden" };
  const b = await prisma.costBooking.create({ data: { ...r.data, tenantId: user.tenantId } });
  await syncCostAmount(user.tenantId, cost.id);
  await audit(user, "CREATE", "CostBooking", b.id, r.data.text ?? undefined);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteCostBooking(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const b = await prisma.costBooking.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true, costEntryId: true } });
  if (!b) return;
  await prisma.costBooking.delete({ where: { id: b.id } });
  await syncCostAmount(user.tenantId, b.costEntryId);
  await audit(user, "DELETE", "CostBooking", b.id);
  revalidatePath("/", "layout");
}
