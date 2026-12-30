"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { BUILDING_HAS_COSTS, buildingHasCosts, pauseUnitRules, unitLabelTaken } from "@/lib/scope-delete";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { pickCustom } from "@/lib/custom";
import {
  propertySchema,
  buildingSchema,
  buildingUpdateSchema,
  unitSchema,
  unitUpdateSchema,
  meterCreateSchema,
  meterUpdateSchema,
  readingSchema,
  parseDecimal,
  type ActionState,
} from "@/lib/schemas";
import { readingProblem } from "@/lib/reading-check";
import { exchangeMeter } from "@/lib/meter-exchange";
import { BUILDING_NOT_FOUND, BUILDING_ONLY_PROPERTY_METER, buildingInProperty } from "@/lib/building-scope";

/** Eigentümer/Vermieter (#121) muss eine Person des Mandanten sein. */
async function landlordValid(tenantId: string, landlordId: string | null) {
  return !landlordId || !!(await prisma.person.findFirst({ where: { id: landlordId, tenantId }, select: { id: true } }));
}

function fail(msg?: string): ActionState {
  return { error: msg ?? "Ungültige Eingabe" };
}
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Property ---
export async function createProperty(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const entries = Object.fromEntries(fd);
  const r = propertySchema.safeParse(entries);
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await landlordValid(user.tenantId, r.data.landlordId))) return fail("Person nicht gefunden");
  const created = await prisma.property.create({
    data: { ...r.data, custom: pickCustom(entries), tenantId: user.tenantId },
  });
  await audit(user, "CREATE", "Property", created.id, r.data.name);
  return done();
}

export async function updateProperty(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const entries = Object.fromEntries(fd);
  const r = propertySchema.safeParse(entries);
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await landlordValid(user.tenantId, r.data.landlordId))) return fail("Person nicht gefunden");
  await prisma.property.updateMany({
    where: { id, tenantId: user.tenantId },
    data: { ...r.data, totalArea: r.data.totalArea ?? null, feeValue: r.data.feeValue ?? 0, custom: pickCustom(entries) },
  });
  await audit(user, "UPDATE", "Property", id, r.data.name);
  return done();
}

export async function deleteProperty(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const res = await prisma.property.deleteMany({ where: { id, tenantId: user.tenantId } });
  if (res.count > 0) await audit(user, "DELETE", "Property", id);
  revalidatePath("/", "layout");
}

// --- Building ---
export async function createBuilding(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = buildingSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  // Property muss zum Mandanten gehören.
  const prop = await prisma.property.findFirst({
    where: { id: r.data.propertyId, tenantId: user.tenantId },
    select: { id: true },
  });
  if (!prop) return fail("Objekt nicht gefunden");
  await prisma.building.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

export async function updateBuilding(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = buildingUpdateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  await prisma.building.updateMany({
    where: { id, tenantId: user.tenantId },
    data: { name: r.data.name },
  });
  return done();
}

export async function deleteBuilding(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  if (await buildingHasCosts(user.tenantId, id)) throw new Error(BUILDING_HAS_COSTS);
  await pauseUnitRules(user.tenantId, { buildingId: id });
  await prisma.building.deleteMany({ where: { id, tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Unit ---
// buildingId "property:<id>" = Objekt ohne Gebäude: das erste Gebäude nehmen oder das
// Standardgebäude anlegen, damit Einheiten nicht erst ein Gebäude voraussetzen (#33).
const PROPERTY_PREFIX = "property:";

export async function createUnit(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const entries = Object.fromEntries(fd);
  const r = unitSchema.safeParse(entries);
  if (!r.success) return fail(r.error.issues[0]?.message);
  let buildingId = r.data.buildingId;
  if (buildingId.startsWith(PROPERTY_PREFIX)) {
    const prop = await prisma.property.findFirst({
      where: { id: buildingId.slice(PROPERTY_PREFIX.length), tenantId: user.tenantId },
      select: { id: true, buildings: { select: { id: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    });
    if (!prop) return fail("Objekt nicht gefunden");
    buildingId =
      prop.buildings[0]?.id ??
      (
        await prisma.building.create({
          data: { tenantId: user.tenantId, propertyId: prop.id, name: (await getTranslations("buildings"))("defaultName") },
        })
      ).id;
  } else {
    const b = await prisma.building.findFirst({ where: { id: buildingId, tenantId: user.tenantId }, select: { id: true } });
    if (!b) return fail("Gebäude nicht gefunden");
  }
  const twice = `„${r.data.label}“ gibt es in diesem Gebäude schon`;
  if (fd.get("confirm") !== twice && (await unitLabelTaken(user.tenantId, buildingId, r.data.label))) return { confirm: twice };
  await prisma.unit.create({ data: { ...r.data, buildingId, custom: pickCustom(entries), tenantId: user.tenantId } });
  return done();
}

export async function updateUnit(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const entries = Object.fromEntries(fd);
  const r = unitUpdateSchema.safeParse(entries);
  if (!r.success) return fail(r.error.issues[0]?.message);
  await prisma.unit.updateMany({ where: { id, tenantId: user.tenantId }, data: { ...r.data, rooms: r.data.rooms ?? null, heatingArea: r.data.heatingArea ?? null, mea: r.data.mea ?? null, custom: pickCustom(entries) } });
  return done();
}

export async function deleteUnit(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  await pauseUnitRules(user.tenantId, { id });
  await prisma.unit.deleteMany({ where: { id, tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Meter ---
export async function createMeter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = meterCreateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const ok = r.data.unitId
    ? await prisma.unit.count({ where: { id: r.data.unitId, tenantId: user.tenantId } })
    : await prisma.property.count({ where: { id: r.data.propertyId, tenantId: user.tenantId } });
  if (!ok) return fail(r.data.unitId ? "Einheit nicht gefunden" : "Objekt nicht gefunden");
  // Gebäude nur bei Haupt-/Allgemeinzählern am Objekt
  if (r.data.buildingId && r.data.unitId) return fail(BUILDING_ONLY_PROPERTY_METER);
  if (!(await buildingInProperty(user.tenantId, r.data.propertyId, r.data.buildingId))) return fail(BUILDING_NOT_FOUND);
  await prisma.meter.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

export async function updateMeter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = meterUpdateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const id = String(fd.get("id") ?? "");
  const meter = await prisma.meter.findFirst({ where: { id, tenantId: user.tenantId }, select: { unitId: true, propertyId: true } });
  if (!meter) return fail("Zähler nicht gefunden");
  if (r.data.buildingId && meter.unitId) return fail(BUILDING_ONLY_PROPERTY_METER);
  if (!(await buildingInProperty(user.tenantId, meter.propertyId, r.data.buildingId))) return fail(BUILDING_NOT_FOUND);
  await prisma.meter.updateMany({ where: { id, tenantId: user.tenantId }, data: r.data });
  return done();
}

export async function deleteMeter(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.meter.deleteMany({
    where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}

// --- MeterReading ---
export async function createReading(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = readingSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const m = await prisma.meter.findFirst({
    where: { id: r.data.meterId, tenantId: user.tenantId },
    select: { id: true },
  });
  if (!m) return fail("Zähler nicht gefunden");
  const problem = await readingProblem(user.tenantId, m.id, r.data.date, r.data.value);
  if (problem && "error" in problem) return fail(problem.error);
  if (problem && fd.get("confirm") !== problem.confirm) return { confirm: problem.confirm };
  await prisma.meterReading.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

// Zählerwechsel (#141): Endstand alt, Anfangsstand neu, gleiche Regeln wie die API (exchange_meter)
export async function exchangeMeterAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const n = (k: string) => parseDecimal(String(fd.get(k) ?? ""));
  const r = await exchangeMeter(user.tenantId, String(fd.get("meterId") ?? ""), {
    date: new Date(String(fd.get("date") ?? "")), finalValue: n("finalValue"), serialNo: String(fd.get("serialNo") ?? ""), initialValue: n("initialValue"),
  });
  if ("error" in r) return fail(r.error);
  return done();
}

export async function deleteReading(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.meterReading.deleteMany({
    where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}
