"use server";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { cleanPrefs, isTableName, readTableColumns, withTablePrefs } from "@/lib/table-columns";

/** Spaltenauswahl einer Tabelle für den angemeldeten Benutzer merken. */
export async function saveTableColumns(table: string, prefs: Record<string, boolean>): Promise<void> {
  const user = await requireUser();
  if (!isTableName(table)) return;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { tableColumns: true } });
  const next = withTablePrefs(readTableColumns(row?.tableColumns), table, cleanPrefs(prefs));
  await prisma.user.update({ where: { id: user.id }, data: { tableColumns: Object.keys(next).length ? next : Prisma.DbNull } });
}
