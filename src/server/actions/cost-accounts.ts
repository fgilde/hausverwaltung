"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { COST_TYPES, DEFAULT_METHODS, isAccountNumber, noteMatches, parseAccountChoice, parseAccountsCsv } from "@/lib/cost-account";
import { loadCostTypes } from "@/server/cost-types";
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

/** Nummer schon vergeben (eigenes Konto oder Standardkonto)? `except` = das gerade bearbeitete Konto bzw. die Kostenart. */
async function numberTaken(tenantId: string, number: number | null, except?: { id?: string; type?: string }) {
  if (number == null) return false;
  if (await prisma.costAccount.findFirst({ where: { tenantId, number, ...(except?.id ? { id: { not: except.id } } : {}) }, select: { id: true } })) return true;
  return (await loadCostTypes(tenantId)).some((x) => x.number === number && x.type !== except?.type);
}

type Method = (typeof DEFAULT_METHODS)[number];
const isMethod = (v: string): v is Method => (DEFAULT_METHODS as readonly string[]).includes(v);

/** Schlüssel-Vorgabe aus dem Formular: leer = keine (erbt), zweiter Schlüssel mit Anteil des ersten. */
function keyData(fd: FormData): { method: Method | null; method2: Method | null; share1Pct: number | null } | { error: string } {
  const m = String(fd.get("method") ?? ""), m2 = String(fd.get("method2") ?? "");
  if ((m && !isMethod(m)) || (m2 && !isMethod(m2))) return { error: "Unbekannter Schlüssel" };
  const raw = String(fd.get("share1Pct") ?? "").trim();
  const pct = raw ? Number(raw) : null;
  if (pct != null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) return { error: "Anteil muss zwischen 0 und 100 liegen" };
  const method: Method | null = m && isMethod(m) ? m : null;
  const method2: Method | null = method && m2 && isMethod(m2) ? m2 : null;
  return { method, method2, share1Pct: method2 ? (pct ?? 50) : null };
}

/** § 35a: "" = wie Kostenart, NONE = keine, sonst Art mit Arbeitskostenanteil in % (leer = 100). */
function s35aData(fd: FormData): { s35aKind: "DIENSTLEISTUNG" | "HANDWERKER" | null; s35aPct: number | null } | { error: string } {
  const k = String(fd.get("s35aKind") ?? "");
  if (k === "NONE") return { s35aKind: null, s35aPct: 0 };
  if (k !== "DIENSTLEISTUNG" && k !== "HANDWERKER") return { s35aKind: null, s35aPct: null };
  const raw = String(fd.get("s35aPct") ?? "").trim();
  const pct = raw ? Number(raw) : null;
  if (pct != null && (!Number.isInteger(pct) || pct < 1 || pct > 100)) return { error: "Arbeitskosten: 1–100 %" };
  return { s35aKind: k, s35aPct: pct };
}

/** Standardkonto (Kostenart): Nummer und Vorgaben ändern; leere Felder = Standard. */
export async function saveCostTypeSetting(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const type = String(fd.get("type") ?? "");
  if (!(COST_TYPES as readonly string[]).includes(type)) return fail("Unbekannte Kostenart");
  const raw = String(fd.get("number") ?? "").trim();
  const number = raw ? Number(raw) : null;
  if (number != null && !isAccountNumber(number)) return fail("Nummer muss vierstellig sein");
  if (await numberTaken(user.tenantId, number, { type })) return fail(`Nummer ${number} ist schon vergeben`);
  const u = String(fd.get("umlagefaehig") ?? "");
  const keys = keyData(fd);
  if ("error" in keys) return fail(keys.error);
  const s35a = s35aData(fd);
  if ("error" in s35a) return fail(s35a.error);
  const data = { number, umlagefaehig: u ? u === "true" : null, ...keys, ...s35a };
  await prisma.costTypeSetting.upsert({
    where: { tenantId_type: { tenantId: user.tenantId, type: type as (typeof COST_TYPES)[number] } },
    create: { tenantId: user.tenantId, type: type as (typeof COST_TYPES)[number], ...data },
    update: data,
  });
  await audit(user, "UPDATE", "CostTypeSetting", type, raw || type);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveCostAccount(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = accountSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const keys = keyData(fd);
  if ("error" in keys) return fail(keys.error);
  const s35a = s35aData(fd);
  if ("error" in s35a) return fail(s35a.error);
  const { id, ...rest } = r.data;
  const data = { ...rest, ...keys, ...s35a };
  // vierstellig; eine bestehende ältere Nummer darf beim Bearbeiten bleiben
  const before = id ? await prisma.costAccount.findFirst({ where: { id, tenantId: user.tenantId }, select: { number: true } }) : null;
  if (data.number != null && !isAccountNumber(data.number) && data.number !== before?.number) return fail("Nummer muss vierstellig sein");
  if (await numberTaken(user.tenantId, data.number, { id })) return fail(`Nummer ${data.number} ist schon vergeben`);
  if (id) {
    const n = await prisma.costAccount.updateMany({ where: { id, tenantId: user.tenantId }, data });
    if (!n.count) return fail("Konto nicht gefunden");
    // Kostenart des Kontos gilt auch für seine Kostenpositionen und Regeln
    await prisma.$transaction([
      prisma.costEntry.updateMany({ where: { tenantId: user.tenantId, accountId: id }, data: { type: data.costType } }),
      prisma.expenseRule.updateMany({ where: { tenantId: user.tenantId, accountId: id }, data: { costType: data.costType } }),
      prisma.expenseRulePart.updateMany({ where: { tenantId: user.tenantId, accountId: id }, data: { costType: data.costType } }),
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
