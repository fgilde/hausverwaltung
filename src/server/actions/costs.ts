"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { costEntrySchema, parseDecimal, type ActionState } from "@/lib/schemas";
import { subcommunityValid } from "@/server/weg";
import { costBuildingError } from "@/lib/building-scope";
import { costShares } from "@/lib/cost-shares";
import { servicePeriodError } from "@/lib/billing-period";
import { parseAccountChoice } from "@/lib/cost-account";
import { bookingTotal } from "@/lib/cost-booking-db";
import { missingFromPrevYear } from "@/lib/cost-copy";
import { parseKeyFields, parseS35a } from "@/server/key-fields";
import type { UnitType } from "@prisma/client";

const UNIT_TYPES: UnitType[] = ["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"];

// Checkboxen kommen mehrfach unter einem Namen, Object.fromEntries behält nur einen (#105).
const unitTypesOf = (fd: FormData) =>
  fd.getAll("unitTypes").map(String).filter((v): v is UnitType => (UNIT_TYPES as string[]).includes(v));

async function parseCost(fd: FormData, tenantId: string) {
  // Konto aus dem Kontenplan (#202): eigenes Konto bestimmt die Kostenart, sonst Standardkonto der Kostenart
  let accountId: string | null = null;
  const choice = parseAccountChoice(String(fd.get("account") ?? ""));
  if (choice && "accountId" in choice) {
    const a = await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId }, select: { id: true, costType: true } });
    if (!a) return { error: "Konto nicht gefunden" };
    accountId = a.id;
    fd.set("type", a.costType);
  } else if (choice) fd.set("type", choice.type);
  // Schlüssel: Standard, eigener Schlüssel des Objekts („KEY:<id>“), optional zweiter Schlüssel
  const keys = await parseKeyFields(fd, tenantId, String(fd.get("propertyId") ?? "") || null, { allowCustom: true });
  if ("error" in keys) return { error: keys.error };
  const s35a = parseS35a(fd);
  if ("error" in s35a) return { error: s35a.error };
  const entries = Object.fromEntries(fd);
  const r = costEntrySchema.safeParse({ ...entries, method: keys.data.method });
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Ungültige Eingabe" };
  const periodError = servicePeriodError(r.data.serviceStart, r.data.serviceEnd);
  if (periodError) return { error: periodError };
  const prop = await prisma.property.findFirst({
    where: { id: r.data.propertyId, tenantId },
    select: { id: true },
  });
  if (!prop) return { error: "Objekt nicht gefunden" };
  if (!(await subcommunityValid(tenantId, r.data.propertyId, r.data.subcommunityId))) {
    return { error: "Untergemeinschaft nicht gefunden" };
  }
  const buildingError = await costBuildingError(tenantId, r.data.propertyId, r.data.buildingId);
  if (buildingError) return { error: buildingError };
  // Festanteil/Direktbetrag je Einheit (#120): Felder share:<unitId>, bei Mieterwechsel share:<unitId>:<leaseId> (#326)
  const raw = [...fd.entries()]
    .filter(([k, v]) => k.startsWith("share:") && String(v).trim())
    .map(([k, v]) => {
      const [unitId, leaseId] = k.slice(6).split(":");
      return { unitId, leaseId: leaseId || null, value: parseDecimal(String(v)) };
    });
  const s = await costShares(tenantId, r.data.propertyId, r.data.method, raw);
  if ("error" in s) return { error: s.error };
  return { data: { ...r.data, ...keys.data, ...s35a, unitTypes: unitTypesOf(fd), accountId }, shares: s.shares };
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
  // Mit Einzelbuchungen (#204) bleibt der Betrag deren Summe
  const booked = await bookingTotal(user.tenantId, id);
  if (booked.count) data.amount = booked.sum;
  const res = await prisma.costEntry.updateMany({
    where: { id, tenantId: user.tenantId, propertyId, year },
    data: {
      ...data, subcommunityId: data.subcommunityId ?? null, buildingId: data.buildingId ?? null, consumptionSharePct: data.consumptionSharePct ?? null, note: data.note ?? null, internalNote: data.internalNote ?? null,
      co2Cost: data.co2Cost ?? null, co2Kg: data.co2Kg ?? null, externalProvider: data.externalProvider ?? null, externalDate: data.externalDate ?? null,
      serviceStart: data.serviceStart ?? null, serviceEnd: data.serviceEnd ?? null, taxDeductible: data.taxDeductible ?? null,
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

/** Nur den Betrag ändern, direkt in der Tabelle (#290). Mit Einzelbuchungen (#204) ist er deren Summe. */
export async function setCostAmount(id: string, raw: string): Promise<ActionState> {
  const user = await requireWriter();
  const amount = raw.trim() ? Math.round(Number(raw) * 100) / 100 : 0;
  if (!Number.isFinite(amount)) return { error: "Ungültige Zahl" };
  const res = await prisma.costEntry.updateMany({ where: { id: String(id), tenantId: user.tenantId, bookings: { none: {} } }, data: { amount } });
  if (!res.count) return { error: "Kostenposition nicht gefunden" };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Umlagefähige Positionen des Vorjahres mit Betrag 0 übernehmen (#290); Vorhandenes wird nicht doppelt angelegt. */
export async function copyCostsFromPreviousYear(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const propertyId = String(fd.get("propertyId") ?? "");
  const year = Number(fd.get("year"));
  if (!Number.isInteger(year)) return;
  const [prev, cur] = await Promise.all([
    prisma.costEntry.findMany({ where: { tenantId: user.tenantId, propertyId, year: year - 1, umlagefaehig: true }, include: { unitShares: true }, orderBy: { createdAt: "asc" } }),
    prisma.costEntry.findMany({ where: { tenantId: user.tenantId, propertyId, year } }),
  ]);
  await prisma.$transaction(missingFromPrevYear(prev, cur).map((data) => prisma.costEntry.create({ data: { ...data, tenantId: user.tenantId, propertyId, year } })));
  revalidatePath("/", "layout");
}

export async function deleteCost(fd: FormData): Promise<void> {
  const user = await requireWriter();
  // mehrere IDs aus der Mehrfachauswahl (#330)
  await prisma.costEntry.deleteMany({ where: { id: { in: fd.getAll("id").map(String) }, tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}
