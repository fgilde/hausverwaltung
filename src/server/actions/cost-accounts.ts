"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { COST_TYPES, DEFAULT_METHODS, noteMatches, parseAccountChoice, parseAccountsCsv } from "@/lib/cost-account";
import type { ActionState } from "@/lib/schemas";

// Kontenplan (#202): eigene Konten anlegen, ändern, löschen und aus CSV übernehmen.

const fail = (msg?: string): ActionState => ({ error: msg ?? "Ungültige Eingabe" });

const accountSchema = z.object({
  id: z.string().optional(),
  number: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || Number.isInteger(v), "Nummer muss eine ganze Zahl sein"),
  name: z.string().trim().min(1, "Bezeichnung fehlt"),
  costType: z.enum(COST_TYPES),
  active: z.string().optional().transform((v) => v !== "false"),
  // Vorgaben für neue Kostenpositionen (#206); leer = keine Vorgabe
  umlagefaehig: z.enum(["", "true", "false"]).optional().transform((v) => (v ? v === "true" : null)),
  method: z.enum(["", ...DEFAULT_METHODS]).optional().transform((v) => (v ? v : null)),
});

async function numberTaken(tenantId: string, number: number | null, exceptId?: string) {
  if (number == null) return false;
  return !!(await prisma.costAccount.findFirst({ where: { tenantId, number, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }));
}

export async function saveCostAccount(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = accountSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, ...data } = r.data;
  if (await numberTaken(user.tenantId, data.number, id)) return fail(`Nummer ${data.number} ist schon vergeben`);
  if (id) {
    const n = await prisma.costAccount.updateMany({ where: { id, tenantId: user.tenantId }, data });
    if (!n.count) return fail("Konto nicht gefunden");
    // Kostenart des Kontos gilt auch für seine Kostenpositionen und Regeln
    await prisma.$transaction([
      prisma.costEntry.updateMany({ where: { tenantId: user.tenantId, accountId: id }, data: { type: data.costType } }),
      prisma.expenseRule.updateMany({ where: { tenantId: user.tenantId, accountId: id }, data: { costType: data.costType } }),
    ]);
  } else {
    await prisma.costAccount.create({ data: { ...data, tenantId: user.tenantId } });
  }
  await audit(user, id ? "UPDATE" : "CREATE", "CostAccount", id ?? null, data.name);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Konto löschen: Kostenpositionen und Regeln behalten ihre Kostenart (Standardkonto). */
export async function deleteCostAccount(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const n = await prisma.costAccount.deleteMany({ where: { id, tenantId: user.tenantId } });
  if (n.count) await audit(user, "DELETE", "CostAccount", id);
  revalidatePath("/", "layout");
}

/** Kontenplan aus CSV übernehmen (1:1, keine Schätzung); vorhandene Nummern werden aktualisiert. */
export async function importCostAccounts(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Bitte eine CSV-Datei wählen");
  if (file.size > 1_000_000) return fail("Datei zu groß (max. 1 MB)");
  const tt = await getTranslations("costType");
  const tm = await getTranslations("allocationMethod");
  const parsed = parseAccountsCsv(await file.text(), (t) => tt(t), (m) => tm(m));
  if ("error" in parsed) return fail(parsed.error);
  let created = 0;
  let updated = 0;
  await prisma.$transaction(async (tx) => {
    for (const a of parsed.accounts) {
      const existing = a.number != null ? await tx.costAccount.findFirst({ where: { tenantId: user.tenantId, number: a.number }, select: { id: true } }) : null;
      if (existing) {
        // Vorgaben nur aus vorhandenen Spalten übernehmen (#206)
        const extra = { ...(a.umlagefaehig !== undefined ? { umlagefaehig: a.umlagefaehig } : {}), ...(a.method !== undefined ? { method: a.method } : {}) };
        await tx.costAccount.update({ where: { id: existing.id }, data: { name: a.name, costType: a.costType, ...extra } });
        await tx.costEntry.updateMany({ where: { tenantId: user.tenantId, accountId: existing.id }, data: { type: a.costType } });
        updated++;
      } else {
        await tx.costAccount.create({ data: { ...a, tenantId: user.tenantId } });
        created++;
      }
    }
  });
  await audit(user, "CREATE", "CostAccount", null, `Import: ${created} neu, ${updated} aktualisiert`);
  revalidatePath("/", "layout");
  return { ok: true, info: `${created + updated}` };
}

/** Mehrere Kostenpositionen einem Konto bzw. dem Standardkonto einer Kostenart zuweisen (#203). */
export async function assignCostAccount(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const ids = [...new Set(fd.getAll("ids").map(String))].filter(Boolean);
  const choice = parseAccountChoice(String(fd.get("account") ?? ""));
  if (!ids.length || !choice) return;
  let data: { accountId: string | null; type: (typeof COST_TYPES)[number] };
  if ("accountId" in choice) {
    const a = await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId: user.tenantId }, select: { id: true, costType: true } });
    if (!a) return;
    data = { accountId: a.id, type: a.costType };
  } else data = { accountId: null, type: choice.type };
  const n = await prisma.costEntry.updateMany({ where: { id: { in: ids }, tenantId: user.tenantId }, data });
  await audit(user, "UPDATE", "CostEntry", null, `Konto zugewiesen: ${n.count} Position(en)`);
  revalidatePath("/", "layout");
}

/** Positionen ohne Konto, deren Notiz mit „Konto <Nummer>“ beginnt, dem Konto zuordnen (#203). Abweichende Kostenart bleibt unberührt. */
export async function assignAccountByNote(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const account = await prisma.costAccount.findFirst({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  if (!account || account.number == null) return fail("Konto nicht gefunden");
  const costs = await prisma.costEntry.findMany({
    where: { tenantId: user.tenantId, accountId: null, note: { startsWith: `Konto ${account.number} ` } },
    select: { id: true, note: true, type: true, amount: true },
  });
  const { match } = noteMatches(account, costs.map((c) => ({ ...c, amount: Number(c.amount) })));
  if (!match.length) return fail("Keine passenden Positionen");
  const n = await prisma.costEntry.updateMany({ where: { id: { in: match }, tenantId: user.tenantId, accountId: null }, data: { accountId: account.id } });
  await audit(user, "UPDATE", "CostAccount", account.id, `Positionen zugeordnet: ${n.count}`);
  revalidatePath("/", "layout");
  return { ok: true, info: String(n.count) };
}
