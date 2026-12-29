"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { applyExpenseRules, ruleEntryData } from "@/server/expense-rules";
import type { ActionState } from "@/lib/schemas";
import { COST_TYPES, parseAccountChoice, type CostTypeKey } from "@/lib/cost-account";
import { parseAmount } from "@/lib/transactions";
import { parseKeyFields, type KeyFields } from "@/server/key-fields";
import { costBuildingError } from "@/lib/building-scope";

const fail = (msg?: string): ActionState => ({ error: msg ?? "Ungültige Eingabe" });
const opt = z.string().trim().optional().transform((v) => v || null);
const bool = z.string().optional().transform((v) => v === "true" || v === "on");


const ruleSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(1),
    propertyId: z.string().min(1),
    costType: z.enum(COST_TYPES),
    umlagefaehig: bool,
    provisional: bool,
    matchIban: opt.transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : null)),
    matchName: opt,
    matchText: opt,
    expectedAmount: opt.transform((v) => (v ? Number(v.replace(",", ".")) : null)).refine((v) => v === null || Number.isFinite(v), "Ungültiger Betrag"),
    tolerancePct: opt.transform((v) => (v ? Number(v) : null)).refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 100), "Toleranz 0–100 %"),
    contractId: opt,
    buildingId: opt, // nur Einheiten dieses Hauses (Objekt mit mehreren Häusern)
    active: z.string().optional().transform((v) => v !== "false"),
  })
  .refine((r) => r.matchIban || r.matchName || r.matchText, "Mindestens ein Erkennungsmerkmal angeben (IBAN, Empfänger oder Verwendungszweck)");

/** Zeilen der Aufteilung; eine einzelne Zeile ohne Wohnung ist keine und steht nur an der Regel. */
async function parseParts(tenantId: string, propertyId: string, raw: string) {
  let input: { account?: unknown; unitId?: unknown; amount?: unknown }[];
  try {
    input = JSON.parse(raw);
  } catch {
    return { error: "Ungültige Eingabe" };
  }
  if (!Array.isArray(input)) return { error: "Ungültige Eingabe" };
  if (input.length < 2 && !input[0]?.unitId) return { rows: [] };
  const rows: { tenantId: string; position: number; costType: CostTypeKey; accountId: string | null; unitId: string | null; amount: number }[] = [];
  for (const [position, x] of input.entries()) {
    const choice = parseAccountChoice(String(x.account ?? ""));
    if (!choice) return { error: "Kostenart oder Konto auswählen" };
    const a = "accountId" in choice ? await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId }, select: { id: true, costType: true } }) : null;
    if ("accountId" in choice && !a) return { error: "Konto nicht gefunden" };
    const unitId = String(x.unitId ?? "") || null;
    if (unitId && !(await prisma.unit.count({ where: { id: unitId, tenantId, building: { propertyId } } }))) return { error: "Die Wohnung gehört nicht zum Objekt" };
    const amount = Math.round((parseAmount(String(x.amount ?? "")) ?? 0) * 100) / 100;
    if (input.length > 1 && !amount) return { error: "Betrag fehlt" };
    rows.push({ tenantId, position, costType: a?.costType ?? (choice as { type: CostTypeKey }).type, accountId: a?.id ?? null, unitId, amount });
  }
  return { rows };
}

export async function saveExpenseRule(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  // Konto aus dem Kontenplan (#202) bestimmt die Kostenart
  let accountId: string | null = null;
  const choice = parseAccountChoice(String(fd.get("account") ?? ""));
  if (choice && "accountId" in choice) {
    const a = await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId: user.tenantId }, select: { id: true, costType: true } });
    if (!a) return fail("Konto nicht gefunden");
    accountId = a.id;
    fd.set("costType", a.costType);
  } else if (choice) fd.set("costType", choice.type);
  const r = ruleSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, ...rest } = r.data;
  const parts = await parseParts(user.tenantId, rest.propertyId, String(fd.get("parts") ?? "[]"));
  if ("error" in parts) return fail(parts.error);
  if (parts.rows.length > 1) {
    if (rest.provisional) return fail("Abschläge mit Jahresrechnung lassen sich nicht aufteilen");
    rest.expectedAmount = Math.round(parts.rows.reduce((s, x) => s + x.amount, 0) * 100) / 100;
  }
  if (!(await prisma.property.findFirst({ where: { id: rest.propertyId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Objekt nicht gefunden");
  const buildingError = await costBuildingError(user.tenantId, rest.propertyId, rest.buildingId);
  if (buildingError) return fail(buildingError);
  // Schlüssel: leer = beim Buchen laut Konto/Objekt, sonst fest an der Regel
  const fromAccount = !String(fd.get("method") ?? "");
  let keys: KeyFields = { method: "AREA", keyId: null, method2: null, key2Id: null, share1Pct: null };
  if (!fromAccount) {
    const k = await parseKeyFields(fd, user.tenantId, rest.propertyId);
    if ("error" in k) return fail(k.error);
    keys = k.data;
  }
  if (rest.contractId && !(await prisma.contract.findFirst({ where: { id: rest.contractId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Vertrag nicht gefunden");
  const data = { ...rest, ...keys, method: keys.method === "CUSTOM" ? "AREA" as const : keys.method, keyFromAccount: fromAccount, accountId };
  if (id) {
    if (!(await prisma.expenseRule.count({ where: { id, tenantId: user.tenantId } }))) return fail("Regel nicht gefunden");
    await prisma.expenseRule.update({ where: { id }, data: { ...data, parts: { deleteMany: {}, create: parts.rows } } });
  } else {
    await prisma.expenseRule.create({ data: { ...data, tenantId: user.tenantId, parts: { create: parts.rows } } });
  }
  await audit(user, id ? "UPDATE" : "CREATE", "ExpenseRule", id ?? null, data.name);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteExpenseRule(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.expenseRule.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

/** Regeln auf alle bisherigen, noch nicht zugeordneten Ausgänge anwenden. */
export async function applyExpenseRulesNow(): Promise<ActionState> {
  const user = await requireWriter();
  const n = await applyExpenseRules(user.tenantId);
  revalidatePath("/", "layout");
  return { ok: true, info: String(n) };
}

/** Jahresrechnung zu Abschlägen: eine Kostenposition mit dem Betrag laut Rechnung. */
const invoiceSchema = z.object({
  ruleId: z.string().min(1),
  year: z.coerce.number().int().min(2000).max(2100),
  amount: z.string().trim().transform((v) => Number(v.replace(",", "."))).refine((v) => Number.isFinite(v) && v >= 0, "Ungültiger Betrag"),
  note: opt,
});

export async function bookAnnualInvoice(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = invoiceSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const rule = await prisma.expenseRule.findFirst({ where: { id: r.data.ruleId, tenantId: user.tenantId } });
  if (!rule) return fail("Regel nicht gefunden");
  await prisma.costEntry.create({
    data: {
      tenantId: user.tenantId, propertyId: rule.propertyId, buildingId: rule.buildingId, year: r.data.year, type: rule.costType, accountId: rule.accountId, amount: r.data.amount,
      ...(await ruleEntryData(user.tenantId, rule, r.data.amount)), note: r.data.note ?? `${rule.name} · Jahresrechnung ${r.data.year}`,
    },
  });
  await audit(user, "CREATE", "CostEntry", null, `${rule.name} Jahresrechnung ${r.data.year}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
