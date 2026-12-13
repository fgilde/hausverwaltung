"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { generateToken } from "@/lib/api-auth";
import { audit } from "@/lib/audit";

export type FeedState = { ok?: boolean; error?: string; token?: string };

/** Neuer geheimer Abo-Link für den eigenen Kalender; ein alter Link wird damit ungültig. */
export async function createCalendarFeed(): Promise<FeedState> {
  const user = await requireWriter();
  const { raw, hash } = generateToken();
  await prisma.user.update({ where: { id: user.id }, data: { calendarTokenHash: hash } });
  await audit(user, "UPDATE", "User", user.id, "Kalender-Abo erstellt");
  revalidatePath("/calendar");
  return { ok: true, token: raw };
}

export async function revokeCalendarFeed(): Promise<void> {
  const user = await requireWriter();
  await prisma.user.update({ where: { id: user.id }, data: { calendarTokenHash: null } });
  await audit(user, "UPDATE", "User", user.id, "Kalender-Abo beendet");
  revalidatePath("/calendar");
}
