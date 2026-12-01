"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { costEntrySchema, parseDecimal, type ActionState } from "@/lib/schemas";
import { subcommunityValid } from "@/server/weg";
import type { UnitType } from "@prisma/client";

const UNIT_TYPES: UnitType[] = ["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"];

// Checkboxen kommen mehrfach unter einem Namen, Object.fromEntries behält nur einen (#105).
const unitTypesOf = (fd: FormData) =>
  fd.getAll("unitTypes").map(String).filter((v): v is UnitType => (UNIT_TYPES as string[]).includes(v));

async function parseCost(fd: FormData, tenantId: string) {
  const r = costEntrySchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  const prop = await prisma.property.findFirst({
    where: { id: r.data.propertyId, tenantId },
    select: { id: true },
  });
  if (!prop) return { error: "Objekt nicht gefunden" };
  if (!(await subcommunityValid(tenantId, r.data.propertyId, r.data.subcommunityId))) {
    return { error: "Untergemeinschaft nicht gefunden" };
  }
  // Festanteil/Direktbetrag je Einheit (#120): Felder share:<unitId>, nur Einheiten des Objekts.
  const raw = [...fd.entries()]
    .filter(([k, v]) => k.startsWith("share:") && String(v).trim())
    .map(([k, v]) => ({ unitId: k.slice(6), value: parseDecimal(String(v)) }));
  if (raw.some((x) => !Number.isFinite(x.value))) return { error: "Ungültiger Festanteil" };
  const valid = new Set(
    (await prisma.unit.findMany({ where: { tenantId, building: { propertyId: r.data.propertyId } }, select: { id: true } })).map((u) => u.id),
  );
  const shares = r.data.method === "CUSTOM" ? raw.filter((x) => valid.has(x.unitId)) : [];
  if (r.data.method === "CUSTOM" && shares.length === 0) return { error: "Festanteil: mindestens eine Einheit angeben" };
  return { data: { ...r.data, unitTypes: unitTypesOf(fd) }, shares };
}

export async function createCost(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = await parseCost(fd, user.tenantId);
  if (!r.data) return { error: r.error };
  await prisma.costEntry.create({ data: { ...r.data, tenantId: user.tenantId, unitShares: { create: r.shares } } });
  revalidatePath("/", "layout");
  return { ok: true };
}

// Bezeichnung, Betrag, Schlüssel usw. nachträglich korrigieren (#97).
export async function updateCost(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = await parseCost(fd, user.tenantId);
  if (!r.data) return { error: r.error };
  const { propertyId, year, ...data } = r.data;
  const res = await prisma.costEntry.updateMany({
    where: { id, tenantId: user.tenantId, propertyId, year },
    data: {
      ...data, subcommunityId: data.subcommunityId ?? null, consumptionSharePct: data.consumptionSharePct ?? null, note: data.note ?? null,
      co2Cost: data.co2Cost ?? null, co2Kg: data.co2Kg ?? null, externalProvider: data.externalProvider ?? null, externalDate: data.externalDate ?? null,
    },
  });
  if (res.count === 0) return { error: "Kostenposition nicht gefunden" };
  await prisma.$transaction([
    prisma.costUnitShare.deleteMany({ where: { costEntryId: id } }),
    prisma.costUnitShare.createMany({ data: r.shares.map((x) => ({ ...x, costEntryId: id })) }),
  ]);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteCost(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.costEntry.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}
