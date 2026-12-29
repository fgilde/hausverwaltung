"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { recordTicketUpdate } from "@/lib/ticket-history";
import { recordBuildingError } from "@/lib/building-scope";
import {
  contractorSchema,
  ticketCreateSchema,
  ticketUpdateSchema,
  ticketTimeSchema,
  maintenanceSchema,
  type ActionState,
} from "@/lib/schemas";

function fail(msg?: string): ActionState {
  return { error: msg ?? "Ungültige Eingabe" };
}
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}
// leere Strings aus optionalen Selects zu null
function nn(v: string | undefined) {
  return v ? v : null;
}

// --- Contractor ---
export async function createContractor(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = contractorSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  await prisma.contractor.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}
// Kontaktdaten usw. nachträglich ändern (#97)
export async function updateContractor(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = contractorSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const res = await prisma.contractor.updateMany({
    where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId },
    data: {
      ...r.data,
      email: nn(r.data.email),
      phone: nn(r.data.phone),
      address: nn(r.data.address),
      website: nn(r.data.website),
      bankName: nn(r.data.bankName),
      note: nn(r.data.note),
    },
  });
  if (res.count === 0) return fail("Handwerker nicht gefunden");
  return done();
}
export async function deleteContractor(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.contractor.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Ticket ---
/**
 * Objekt, Haus, Wohnung, Handwerker und Bearbeiter müssen zum Mandanten gehören; das Haus zum Objekt.
 * Mit Wohnung zählt deren Haus (buildingId entfällt). Fehlertext oder null.
 */
async function ticketRefsError(tenantId: string, d: { propertyId?: string; buildingId?: string; unitId?: string; contractorId?: string; assigneeId?: string }) {
  if (d.propertyId && !(await prisma.property.count({ where: { id: d.propertyId, tenantId } }))) return "Objekt nicht gefunden";
  if (d.unitId && !(await prisma.unit.count({ where: { id: d.unitId, tenantId, ...(d.propertyId ? { building: { propertyId: d.propertyId } } : {}) } }))) return "Einheit nicht gefunden";
  if (!d.unitId && d.buildingId) {
    const err = await recordBuildingError(tenantId, d.propertyId, d.buildingId);
    if (err) return err;
  }
  if (d.contractorId && !(await prisma.contractor.count({ where: { id: d.contractorId, tenantId } }))) return "Handwerker nicht gefunden";
  if (d.assigneeId && !(await prisma.user.count({ where: { id: d.assigneeId, tenantId } }))) return "Bearbeiter nicht gefunden";
  return null;
}

export async function createTicket(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = ticketCreateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const refsError = await ticketRefsError(user.tenantId, r.data);
  if (refsError) return fail(refsError);
  const created = await prisma.ticket.create({
    data: {
      tenantId: user.tenantId,
      title: r.data.title,
      description: r.data.description,
      category: r.data.category,
      priority: r.data.priority,
      propertyId: nn(r.data.propertyId),
      buildingId: r.data.unitId ? null : nn(r.data.buildingId),
      unitId: nn(r.data.unitId),
      contractorId: nn(r.data.contractorId),
      assigneeId: nn(r.data.assigneeId),
      dueDate: r.data.dueDate,
      reminderDate: r.data.reminderDate,
    },
  });
  await audit(user, "CREATE", "Ticket", created.id, r.data.title);
  return done();
}
export async function updateTicket(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = ticketUpdateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const refsError = await ticketRefsError(user.tenantId, r.data);
  if (refsError) return fail(refsError);
  const before = await prisma.ticket.findFirst({
    where: { id, tenantId: user.tenantId },
    select: { status: true, reporterId: true, visitAt: true, reporter: { select: { email: true } } },
  });
  if (!before) return fail("Ticket nicht gefunden");
  const visitAt = r.data.visitAt ?? null;
  await prisma.ticket.updateMany({
    where: { id, tenantId: user.tenantId },
    data: {
      title: r.data.title,
      description: r.data.description,
      category: r.data.category,
      priority: r.data.priority,
      status: r.data.status,
      propertyId: nn(r.data.propertyId),
      buildingId: r.data.unitId ? null : nn(r.data.buildingId),
      unitId: nn(r.data.unitId),
      contractorId: nn(r.data.contractorId),
      assigneeId: nn(r.data.assigneeId),
      dueDate: r.data.dueDate,
      reminderDate: r.data.reminderDate,
      visitAt,
    },
  });
  // Melder (Portal-Mieter) über Status, Nachricht und Handwerkertermin informieren (#100):
  // Verlauf im Portal, Glocke und, wenn eingeschaltet, E-Mail.
  const statusChanged = before.status !== r.data.status;
  const visitChanged = (before.visitAt?.getTime() ?? null) !== (visitAt?.getTime() ?? null);
  const message = r.data.reporterMessage;
  if (before.reporterId && (statusChanged || visitChanged || message)) {
    await recordTicketUpdate(user.tenantId, user.name, { ...before, id, title: r.data.title }, {
      status: statusChanged ? r.data.status : undefined,
      visitChanged,
      visitAt,
      message,
    });
  }
  await audit(user, "UPDATE", "Ticket", id, r.data.title);
  return done();
}

// Kommentar zum Ticket aus der Verwaltung (#119): landet im Verlauf, den Melder nur auf Wunsch benachrichtigen.
export async function addTicketComment(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const message = String(fd.get("message") ?? "").trim();
  if (!message) return fail("Nachricht fehlt");
  const ticket = await prisma.ticket.findFirst({
    where: { id, tenantId: user.tenantId },
    select: { id: true, title: true, reporterId: true, reporter: { select: { email: true } } },
  });
  if (!ticket) return fail("Ticket nicht gefunden");
  await recordTicketUpdate(user.tenantId, user.name, ticket, { message }, fd.get("notify") === "on");
  await audit(user, "UPDATE", "Ticket", id, "Kommentar");
  return done();
}

// Zeiterfassung: Minuten auf ein Ticket addieren.
export async function addTicketTime(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const r = ticketTimeSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return;
  await prisma.ticket.updateMany({
    where: { id: r.data.id, tenantId: user.tenantId },
    data: { timeSpentMin: { increment: r.data.minutes } },
  });
  revalidatePath("/", "layout");
}
export async function deleteTicket(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.ticket.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- MaintenanceContract ---
export async function createMaintenance(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = maintenanceSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const prop = await prisma.property.findFirst({ where: { id: r.data.propertyId, tenantId: user.tenantId }, select: { id: true } });
  if (!prop) return fail("Objekt nicht gefunden");
  const buildingError = await recordBuildingError(user.tenantId, r.data.propertyId, r.data.buildingId);
  if (buildingError) return fail(buildingError);
  const contractorId = nn(r.data.contractorId);
  if (contractorId && !(await prisma.contractor.findFirst({ where: { id: contractorId, tenantId: user.tenantId }, select: { id: true } })))
    return fail("Handwerker nicht gefunden");
  await prisma.maintenanceContract.create({
    data: { ...r.data, tenantId: user.tenantId, contractorId },
  });
  return done();
}
// Vertragsdetails, Intervall, Fälligkeit nachträglich ändern (#97)
export async function updateMaintenance(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = maintenanceSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const prop = await prisma.property.findFirst({ where: { id: r.data.propertyId, tenantId: user.tenantId }, select: { id: true } });
  if (!prop) return fail("Objekt nicht gefunden");
  const buildingError = await recordBuildingError(user.tenantId, r.data.propertyId, r.data.buildingId);
  if (buildingError) return fail(buildingError);
  const contractorId = nn(r.data.contractorId);
  if (contractorId && !(await prisma.contractor.findFirst({ where: { id: contractorId, tenantId: user.tenantId }, select: { id: true } })))
    return fail("Handwerker nicht gefunden");
  const res = await prisma.maintenanceContract.updateMany({
    where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId },
    data: { ...r.data, buildingId: nn(r.data.buildingId), contractorId, note: nn(r.data.note) },
  });
  if (res.count === 0) return fail("Wartungsvertrag nicht gefunden");
  return done();
}
export async function deleteMaintenance(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.maintenanceContract.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}
// nächsten Fälligkeitstermin um Intervall vorrücken
export async function advanceMaintenance(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const mc = await prisma.maintenanceContract.findFirst({ where: { id, tenantId: user.tenantId } });
  if (mc) {
    const next = new Date(mc.nextDue);
    next.setMonth(next.getMonth() + mc.intervalMonths);
    await prisma.maintenanceContract.update({ where: { id: mc.id }, data: { nextDue: next } });
  }
  revalidatePath("/", "layout");
}
