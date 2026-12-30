"use server";

import type { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { countStepsAfterEnd, dropStepsAfterEnd, endBeforeStart, END_BEFORE_START } from "@/lib/lease-end";
import { leaseConfirm } from "@/server/lease-confirm";
import { requireWriter } from "@/lib/rbac";
import { pickCustom } from "@/lib/custom";
import { answerRentIncrease, createRentIncrease } from "@/lib/rent-increase-db";
import { depositInstallments } from "@/lib/deposit";
import { syncReductionCharges } from "@/lib/api-ops";
import { reductionError } from "@/lib/rent-components";
import {
  leaseCreateSchema,
  leaseUpdateSchema,
  rentComponentSchema,
  componentAdjustSchema,
  rentAdjustmentSchema,
  depositSchema,
  depositDeductionSchema,
  renterSchema,
  renterDatesSchema,
  personSchema,
  rentIncreaseSchema,
  personsNum,
  type ActionState,
} from "@/lib/schemas";

function fail(msg?: string): ActionState {
  return { error: msg ?? "Ungültige Eingabe" };
}
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Lease ---
export async function createLease(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const entries = Object.fromEntries(fd);
  const r = leaseCreateSchema.safeParse(entries);
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (endBeforeStart(r.data.startDate, r.data.endDate)) return fail(END_BEFORE_START);

  // Mehrere Mieter möglich (personIds als Mehrfachfeld); Duplikate entfernen.
  const personIds = [...new Set(fd.getAll("personIds").map(String).filter(Boolean))];
  // Neue Mieter direkt im Vertragsdialog (#156): Zeilen newPerson.*, gleiche Prüfung wie „Neue Person“
  const col = (k: string) => fd.getAll(`newPerson.${k}`).map(String);
  const newPersons: z.infer<typeof personSchema>[] = [];
  for (const [i, firstName] of col("firstName").entries()) {
    const p = personSchema.safeParse({ firstName, lastName: col("lastName")[i] ?? "", email: col("email")[i], phone: col("phone")[i], type: "MIETER" });
    if (!p.success) return fail(p.error.issues[0]?.message);
    newPersons.push(p.data);
  }
  if (personIds.length + newPersons.length === 0) return fail("Mindestens eine Person wählen");

  const [unit, persons] = await Promise.all([
    prisma.unit.findFirst({ where: { id: r.data.unitId, tenantId: user.tenantId }, select: { id: true } }),
    prisma.person.findMany({ where: { id: { in: personIds }, tenantId: user.tenantId }, select: { id: true } }),
  ]);
  if (!unit) return fail("Einheit nicht gefunden");
  if (persons.length !== personIds.length) return fail("Person nicht gefunden");
  const confirm = await leaseConfirm(user.tenantId, fd, { overlap: { unitId: unit.id, start: r.data.startDate, end: r.data.endDate ?? null } });
  if (confirm) return { confirm };

  // personId (API-Feld) hier verwerfen — das Web-Formular nutzt personIds.
  const { unitId, personId: _ignored, ...data } = r.data;
  void _ignored;
  await prisma.$transaction(async (tx) => {
    for (const p of newPersons) {
      const created = await tx.person.create({ data: { ...p, tenantId: user.tenantId }, select: { id: true } });
      personIds.push(created.id);
    }
    await tx.lease.create({
      data: {
        ...data,
        custom: pickCustom(entries),
        tenantId: user.tenantId,
        unitId,
        renters: { create: personIds.map((personId) => ({ tenantId: user.tenantId, personId })) },
      },
    });
  });
  return done();
}

export async function updateLease(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = leaseUpdateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  // Einheit muss zum Mandanten gehören (Vertrag kann auf andere Einheit umgezogen werden).
  const unit = await prisma.unit.findFirst({
    where: { id: r.data.unitId, tenantId: user.tenantId },
    select: { id: true },
  });
  if (!unit) return fail("Einheit nicht gefunden");
  const cur = await prisma.lease.findFirst({ where: { id, tenantId: user.tenantId }, select: { unitId: true, startDate: true, endDate: true } });
  if (!cur) return fail("Vertrag nicht gefunden");
  const { startDate: start } = r.data;
  const end = r.data.endDate ?? null;
  if (endBeforeStart(start, end)) return fail(END_BEFORE_START);
  // Überschneidung nur melden, wenn Einheit oder Laufzeit geändert wird
  const moved = cur.unitId !== unit.id || +cur.startDate !== +start || (cur.endDate?.getTime() ?? null) !== (end?.getTime() ?? null);
  const confirm = await leaseConfirm(user.tenantId, fd, {
    overlap: moved ? { unitId: unit.id, start, end, exceptId: id } : undefined,
    steps: end ? await countStepsAfterEnd(user.tenantId, id, end) : 0,
  });
  if (confirm) return { confirm };
  await prisma.lease.updateMany({
    where: { id, tenantId: user.tenantId },
    data: { ...r.data, endDate: end, noticePeriodM: r.data.noticePeriodM ?? null, custom: pickCustom(Object.fromEntries(fd)) },
  });
  if (r.data.endDate) await dropStepsAfterEnd(user.tenantId, id);
  return done();
}

export async function deleteLease(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.lease.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Renter (Mitmieter) ---
async function assertLease(tenantId: string, leaseId: string) {
  return prisma.lease.findFirst({ where: { id: leaseId, tenantId }, select: { id: true } });
}

export async function addRenter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = renterSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await assertLease(user.tenantId, r.data.leaseId))) return fail("Vertrag nicht gefunden");
  // Person muss zum selben Mandanten gehören (sonst ließe sich eine fremde Person verknüpfen)
  if (!(await prisma.person.findFirst({ where: { id: r.data.personId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Person nicht gefunden");
  if (r.data.moveIn && r.data.moveOut && r.data.moveOut < r.data.moveIn) return fail("Auszug liegt vor Einzug");
  await prisma.renter.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

export async function updateRenter(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = renterDatesSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, ...data } = r.data;
  if (data.moveIn && data.moveOut && data.moveOut < data.moveIn) return fail("Auszug liegt vor Einzug");
  await prisma.renter.updateMany({ where: { id, tenantId: user.tenantId }, data });
  return done();
}

// Personenzahl ab Datum während des Vertrags (#90); gleiches Datum überschreibt.
export async function addOccupancy(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const leaseId = String(fd.get("leaseId") ?? "");
  const validFrom = new Date(`${String(fd.get("validFrom") ?? "")}T00:00:00Z`);
  const persons = Number(fd.get("persons"));
  if (Number.isNaN(validFrom.getTime())) return fail("Datum fehlt");
  if (!personsNum.safeParse(persons).success) return fail("Personenzahl muss 0 oder größer sein, in Schritten von 0,5");
  if (!(await assertLease(user.tenantId, leaseId))) return fail("Vertrag nicht gefunden");
  await prisma.leaseOccupancy.upsert({
    where: { leaseId_validFrom: { leaseId, validFrom } },
    create: { tenantId: user.tenantId, leaseId, validFrom, persons, note: String(fd.get("note") ?? "").trim() || null },
    update: { persons, ...(fd.has("note") ? { note: String(fd.get("note") ?? "").trim() || null } : {}) },
  });
  return done();
}

export async function deleteOccupancy(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.leaseOccupancy.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

export async function deleteRenter(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.renter.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- RentComponent ---
export async function createComponent(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = rentComponentSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await assertLease(user.tenantId, r.data.leaseId))) return fail("Vertrag nicht gefunden");
  if (r.data.effectiveDate && r.data.endDate && r.data.endDate < r.data.effectiveDate) return fail("„Gültig bis“ liegt vor „Gültig ab“");
  await prisma.rentComponent.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

/** Betrag ab Datum ändern (#87): alter Bestandteil endet am Vortag, neuer gilt ab dem Datum (0 = nur beenden). */
export async function adjustComponent(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = componentAdjustSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const { id, amount, effectiveDate } = r.data;
  if (Number.isNaN(effectiveDate.getTime())) return fail("Ungültiges Datum");
  const c = await prisma.rentComponent.findFirst({ where: { id, tenantId: user.tenantId } });
  if (!c) return fail("Bestandteil nicht gefunden");
  if (c.endDate) return fail("Bestandteil ist bereits beendet");
  if (c.effectiveDate && effectiveDate <= c.effectiveDate) return fail("Datum muss nach „Gültig ab“ des bisherigen Betrags liegen");
  const dayBefore = new Date(effectiveDate.getTime() - 86_400_000);
  await prisma.$transaction([
    prisma.rentComponent.update({ where: { id: c.id }, data: { endDate: dayBefore } }),
    ...(amount > 0
      ? [prisma.rentComponent.create({ data: { tenantId: c.tenantId, leaseId: c.leaseId, type: c.type, amount, note: c.note, effectiveDate } })]
      : []),
  ]);
  return done();
}

export async function deleteComponent(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.rentComponent.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- RentAdjustment ---
export async function createAdjustment(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  // Mieterhöhung mit Zustimmung (#155): Begründung, Sperrfrist und Kappungsgrenze prüfen
  if (fd.get("type") === "ZUSTIMMUNG") {
    const z = rentIncreaseSchema.safeParse(Object.fromEntries(fd));
    if (!z.success) return fail(z.error.issues[0]?.message);
    const c = await createRentIncrease(user.tenantId, z.data);
    return "error" in c ? fail(c.error) : done();
  }
  const r = rentAdjustmentSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await assertLease(user.tenantId, r.data.leaseId))) return fail("Vertrag nicht gefunden");
  await prisma.rentAdjustment.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

// Anpassung anwenden: setzt Kaltmiete des Vertrags auf newRentCold.
export async function applyAdjustment(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const adj = await prisma.rentAdjustment.findFirst({
    where: { id, tenantId: user.tenantId },
    include: { lease: { select: { id: true, tenantId: true } } },
  });
  // erst ab dem Stichtag; Mieterhöhung mit Zustimmung erst nach Zustimmung (#155)
  if (adj && adj.lease.tenantId === user.tenantId && adj.effectiveDate <= new Date() && (adj.type !== "ZUSTIMMUNG" || adj.status === "ZUGESTIMMT")) {
    await prisma.$transaction([
      prisma.lease.update({ where: { id: adj.leaseId }, data: { rentCold: adj.newRentCold } }),
      prisma.rentAdjustment.update({ where: { id: adj.id }, data: { applied: true } }),
    ]);
  }
  revalidatePath("/", "layout");
}

// Antwort auf ein Mieterhöhungsverlangen bzw. Zugang erfassen (#155)
export async function answerRentIncreaseAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const status = String(fd.get("status") ?? "");
  if (status !== "ANGEFRAGT" && status !== "ZUGESTIMMT" && status !== "ABGELEHNT") return fail("Status wählen");
  const raw = String(fd.get("receivedAt") ?? "").trim();
  const receivedAt = raw ? new Date(raw) : null;
  if (receivedAt && Number.isNaN(receivedAt.getTime())) return fail("Ungültiges Datum");
  const r = await answerRentIncrease(user.tenantId, String(fd.get("id") ?? ""), { status, receivedAt });
  return "error" in r ? fail(r.error) : done();
}

export async function deleteAdjustment(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.rentAdjustment.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Deposit ---
export async function upsertDeposit(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = depositSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  if (!(await assertLease(user.tenantId, r.data.leaseId))) return fail("Vertrag nicht gefunden");
  const { leaseId, accountId, ...rest } = r.data;
  const data = { ...rest, accountId: accountId || null };
  await prisma.deposit.upsert({
    where: { leaseId },
    create: { ...data, leaseId, tenantId: user.tenantId },
    update: data,
  });
  return done();
}

/** Kaution als Sollstellung in 1–3 Raten (§ 551 Abs. 2 BGB); danach läuft sie über den Bankabgleich. */
export async function createDepositCharges(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const leaseId = String(fd.get("leaseId") ?? "");
  const count = Number(fd.get("count"));
  if (count !== 1 && count !== 2 && count !== 3) return fail("1 bis 3 Raten");
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, tenantId: user.tenantId },
    select: { startDate: true, deposit: { select: { amount: true } }, charges: { where: { type: "KAUTION" }, select: { id: true } } },
  });
  if (!lease) return fail("Vertrag nicht gefunden");
  if (!lease.deposit || !(Number(lease.deposit.amount) > 0)) return fail("Erst die Kaution erfassen");
  if (lease.charges.length) return fail("Für diesen Vertrag gibt es schon Kautions-Sollstellungen");
  const rates = depositInstallments(Number(lease.deposit.amount), lease.startDate, count);
  await prisma.charge.createMany({
    data: rates.map((r) => ({
      tenantId: user.tenantId,
      leaseId,
      type: "KAUTION" as const,
      period: new Date(Date.UTC(r.dueDate.getUTCFullYear(), r.dueDate.getUTCMonth(), 1)),
      dueDate: r.dueDate,
      amount: r.amount,
      description: r.of > 1 ? `Kaution Rate ${r.no}/${r.of}` : "Kaution",
    })),
  });
  return done();
}

export async function addDepositDeduction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = depositDeductionSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const dep = await prisma.deposit.findFirst({ where: { id: r.data.depositId, tenantId: user.tenantId }, select: { id: true } });
  if (!dep) return fail("Kaution nicht gefunden");
  await prisma.depositDeduction.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}

export async function deleteDepositDeduction(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.depositDeduction.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

export async function deleteDeposit(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.deposit.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

const dayOrNull = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

// --- Mietminderung ---
export async function saveReduction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const leaseId = String(fd.get("leaseId") ?? "");
  const from = dayOrNull(fd.get("from"));
  const to = dayOrNull(fd.get("to"));
  const num = (k: string) => {
    const s = String(fd.get(k) ?? "").trim().replace(",", ".");
    return s ? Number(s) : null;
  };
  const pct = num("pct");
  const amount = num("amount");
  if (!from) return fail("Beginn fehlt");
  if (to === undefined) return fail("Datum ungültig");
  const err = reductionError({ from, to, pct, amount });
  if (err) return fail(err);
  if (!(await assertLease(user.tenantId, leaseId))) return fail("Vertrag nicht gefunden");
  const data = { from, to, pct, amount, warm: fd.get("basis") !== "COLD", reason: String(fd.get("reason") ?? "").trim() || null };
  const before = await prisma.rentReduction.findMany({ where: { tenantId: user.tenantId, leaseId } });
  if (id) {
    const r = await prisma.rentReduction.updateMany({ where: { id, tenantId: user.tenantId, leaseId }, data });
    if (r.count === 0) return fail("Minderung nicht gefunden");
  } else await prisma.rentReduction.create({ data: { tenantId: user.tenantId, leaseId, ...data } });
  await syncReductionCharges(user.tenantId, leaseId, before);
  return done();
}

export async function deleteReduction(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const r = await prisma.rentReduction.findFirst({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId }, select: { id: true, leaseId: true } });
  if (r) {
    const before = await prisma.rentReduction.findMany({ where: { tenantId: user.tenantId, leaseId: r.leaseId } });
    await prisma.rentReduction.delete({ where: { id: r.id } });
    await syncReductionCharges(user.tenantId, r.leaseId, before);
  }
  revalidatePath("/", "layout");
}

// --- Mitbewohner (nicht Vertragspartei) ---
/** Personenzahl am Stichtag: letzter Personenstand bis dahin, sonst die Zahl im Vertrag. */
async function personsAt(leaseId: string, at: Date): Promise<number> {
  const o = await prisma.leaseOccupancy.findFirst({ where: { leaseId, validFrom: { lte: at } }, orderBy: { validFrom: "desc" }, select: { persons: true } });
  if (o) return o.persons;
  return (await prisma.lease.findUnique({ where: { id: leaseId }, select: { personCount: true } }))?.personCount ?? 0;
}

/** Personenstand ab `at` um `delta` verschieben (auch alle späteren Einträge). */
async function shiftPersons(tenantId: string, leaseId: string, at: Date, delta: number, note: string) {
  const current = await personsAt(leaseId, at);
  await prisma.leaseOccupancy.updateMany({ where: { leaseId, validFrom: { gt: at } }, data: { persons: { increment: delta } } });
  await prisma.leaseOccupancy.upsert({
    where: { leaseId_validFrom: { leaseId, validFrom: at } },
    create: { tenantId, leaseId, validFrom: at, persons: Math.max(0, current + delta), note },
    update: { persons: Math.max(0, current + delta) },
  });
}

/** Wirkung eines mitgezählten Mitbewohners auf den Personenstand: +1 ab Einzug, −1 ab dem Tag nach dem Auszug; `sign` −1 nimmt sie zurück. */
async function countResident(tenantId: string, leaseId: string, r: { name: string | null; moveIn: Date | null; moveOut: Date | null; counted: boolean } | null, sign: 1 | -1) {
  if (!r?.counted) return;
  const label = r.name ?? "Mitbewohner";
  if (r.moveIn) await shiftPersons(tenantId, leaseId, r.moveIn, sign, `Einzug ${label}`);
  if (r.moveOut) await shiftPersons(tenantId, leaseId, new Date(r.moveOut.getTime() + 86_400_000), -sign, `Auszug ${label}`);
}

export async function saveResident(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const leaseId = String(fd.get("leaseId") ?? "");
  const personId = String(fd.get("personId") ?? "") || null;
  const name = String(fd.get("name") ?? "").trim() || null;
  const moveIn = dayOrNull(fd.get("moveIn"));
  const moveOut = dayOrNull(fd.get("moveOut"));
  const note = String(fd.get("note") ?? "").trim() || null;
  if (moveIn === undefined || moveOut === undefined) return fail("Datum ungültig");
  if (!personId && !name) return fail("Person oder Name angeben");
  if (moveIn && moveOut && moveOut < moveIn) return fail("Auszug vor Einzug");
  if (!(await assertLease(user.tenantId, leaseId))) return fail("Vertrag nicht gefunden");
  if (personId && !(await prisma.person.findFirst({ where: { id: personId, tenantId: user.tenantId }, select: { id: true } }))) return fail("Person nicht gefunden");
  const data = { personId, name, moveIn, moveOut, note, counted: fd.get("adjustPersons") === "on" };
  const before = id ? await prisma.leaseResident.findFirst({ where: { id, tenantId: user.tenantId, leaseId } }) : null;
  if (id && !before) return fail("Mitbewohner nicht gefunden");
  if (before) await prisma.leaseResident.update({ where: { id }, data });
  else await prisma.leaseResident.create({ data: { tenantId: user.tenantId, leaseId, ...data } });
  // Personenstand mitführen: bisherige Wirkung zurücknehmen, neue anwenden
  await countResident(user.tenantId, leaseId, before, -1);
  await countResident(user.tenantId, leaseId, data, 1);
  return done();
}

export async function deleteResident(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const r = await prisma.leaseResident.findFirst({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  if (r) {
    await prisma.leaseResident.delete({ where: { id: r.id } });
    await countResident(user.tenantId, r.leaseId, r, -1);
  }
  revalidatePath("/", "layout");
}
