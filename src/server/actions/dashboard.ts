"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { normalizeTiles } from "@/lib/dashboard-tiles";
import type { ActionState } from "@/lib/schemas";

/** Kachelauswahl des angemeldeten Benutzers speichern; reset = Standard. */
export async function saveDashboardTiles(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  let tiles: unknown = null;
  if (fd.get("intent") !== "reset") {
    try {
      tiles = JSON.parse(String(fd.get("tiles") ?? "null"));
    } catch {
      return { error: "Ungültige Auswahl" };
    }
    if (!Array.isArray(tiles)) return { error: "Ungültige Auswahl" };
  }
  await prisma.user.update({ where: { id: user.id }, data: { dashboardTiles: tiles === null ? Prisma.DbNull : normalizeTiles(tiles) } });
  revalidatePath("/", "layout");
  return { ok: true };
}
