"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { removePerson } from "@/lib/record-delete";
import { personSchema, type ActionState } from "@/lib/schemas";
import { pickCustom } from "@/lib/custom";

export async function createPerson(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const entries = Object.fromEntries(fd);
  const r = personSchema.safeParse(entries);
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  await prisma.person.create({ data: { ...r.data, custom: pickCustom(entries), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updatePerson(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const entries = Object.fromEntries(fd);
  const r = personSchema.safeParse(entries);
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  // Leere Felder im Formular löschen den Wert (undefined würde Prisma ignorieren).
  const data = Object.fromEntries(Object.entries(r.data).map(([k, v]) => [k, v ?? null]));
  await prisma.person.updateMany({ where: { id, tenantId: user.tenantId }, data: { ...data, custom: pickCustom(entries) } });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deletePerson(fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = await removePerson(user.tenantId, id);
  if ("error" in r) return { error: r.error };
  await audit(user, "DELETE", "Person", id, r.summary);
  revalidatePath("/", "layout");
  return { ok: true };
}
