"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import {
  accountSchema,
  chargeSchema,
  paymentSchema,
  mandateSchema,
  generateSchema,
  type ActionState,
} from "@/lib/schemas";
import { importCamtStatement } from "@/lib/bank-booking";
import { ensureDefaultAccounts } from "@/lib/accounts";
import { generateAreaCharges, generateLeaseCharges } from "@/lib/api-ops";
import { audit } from "@/lib/audit";
import { saveFile } from "@/lib/storage";
import { money } from "@/lib/format";
import { dunningFor } from "@/server/dunning";
import { queueEmails } from "@/server/outbox";

// Standard-Kontenrahmen für den Mandanten anlegen (idempotent).
export async function seedDefaultAccounts(): Promise<void> {
  const user = await requireWriter();
  await ensureDefaultAccounts(prisma, user.tenantId);
  revalidatePath("/", "layout");
}

function fail(msg?: string): ActionState {
  return { error: msg ?? "Ungültige Eingabe" };
}
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Account ---
export async function createAccount(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = accountSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  await prisma.account.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}
export async function updateAccount(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const r = accountSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const acc = await prisma.account.findFirst({ where: { id, tenantId: user.tenantId }, select: { id: true } });
  if (!acc) return fail("Konto nicht gefunden");
  await prisma.account.update({ where: { id: acc.id }, data: { name: r.data.name, type: r.data.type, iban: r.data.iban ?? null } });
  return done();
}
export async function deleteAccount(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.account.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Charge (manuell) ---
export async function createCharge(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = chargeSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  await prisma.charge.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}
export async function deleteCharge(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.charge.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- Sollstellungslauf: Miete für aktive Verträge eines Monats ---
export async function generateCharges(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = generateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const [y, m] = r.data.month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const due = new Date(Date.UTC(y, m - 1, 3));

  let created = await generateLeaseCharges(user.tenantId, first, last, due);
  const areaCreated = await generateAreaCharges(user.tenantId, first, due, last);
  created += areaCreated;
  // Nichts angelegt: im Dialog stehen lassen statt „gespeichert“ (#106), mit dem Grund.
  if (created === 0) {
    // gleiche Bedingung wie generateAreaCharges: im Monat aktive Teilflächen mit €/m²
    const activeAreas = await prisma.areaAllocation.count({
      where: {
        tenantId: user.tenantId,
        outdoor: false,
        pricePerSqm: { not: null },
        from: { lte: last },
        OR: [{ to: null }, { to: { gte: first } }],
        property: { areaModel: true },
      },
    });
    const activeLeases = await prisma.lease.count({
      where: { tenantId: user.tenantId, startDate: { lte: last }, OR: [{ endDate: null }, { endDate: { gte: first } }] },
    });
    return fail(
      activeLeases === 0 && activeAreas === 0
        ? `Kein Mietverhältnis ist im ${r.data.month} aktiv. Beginn und Ende der Verträge prüfen.`
        : "Keine neuen Sollstellungen: für diesen Monat sind schon alle angelegt.",
    );
  }
  revalidatePath("/", "layout");
  return done();
}

// --- Payment ---
export async function createPayment(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  // Vorhandene Kontobewegung (Bank-Sync/Import) der Sollstellung zuordnen statt doppelt zu buchen (#106).
  const existingId = String(fd.get("existingPaymentId") ?? "");
  if (existingId) {
    const chargeId = String(fd.get("chargeId") ?? "");
    const [p, c] = await Promise.all([
      prisma.payment.findFirst({ where: { id: existingId, tenantId: user.tenantId, direction: "EINGANG" }, select: { id: true } }),
      prisma.charge.findFirst({ where: { id: chargeId, tenantId: user.tenantId }, select: { id: true } }),
    ]);
    if (!p) return fail("Kontobewegung nicht gefunden");
    if (!c) return fail("Sollstellung nicht gefunden");
    await prisma.payment.update({ where: { id: p.id }, data: { chargeId: c.id } });
    return done();
  }
  const r = paymentSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  // Zugehörigkeit prüfen (Charge/Account des Mandanten)
  if (r.data.chargeId) {
    const c = await prisma.charge.findFirst({ where: { id: r.data.chargeId, tenantId: user.tenantId }, select: { id: true } });
    if (!c) return fail("Sollstellung nicht gefunden");
  }
  await prisma.payment.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}
export async function deletePayment(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const p = await prisma.payment.findFirst({
    where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId },
    select: { id: true, amount: true, splitFromId: true },
  });
  if (!p) return;
  // Teilbetrag (#106) löschen: Betrag geht zurück an die ursprüngliche Buchung
  await prisma.$transaction([
    ...(p.splitFromId ? [prisma.payment.update({ where: { id: p.splitFromId }, data: { amount: { increment: p.amount } } })] : []),
    prisma.payment.delete({ where: { id: p.id } }),
  ]);
  revalidatePath("/", "layout");
}

// Kontobewegung: Notiz + verknüpfte Belege/Dokumente setzen (#23).
export async function updatePaymentDetails(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const id = String(fd.get("id") ?? "");
  const note = String(fd.get("note") ?? "").trim() || null;
  const documentIds = [...new Set(fd.getAll("documentIds").map(String).filter(Boolean))];

  const payment = await prisma.payment.findFirst({
    where: { id, tenantId: user.tenantId },
    select: { id: true, direction: true, amount: true, splitFromId: true },
  });
  if (!payment) return fail("Buchung nicht gefunden");
  // Zuordnung zur Sollstellung ändern oder lösen, z. B. nach falscher Auto-Zuordnung (#106).
  const chargeId = fd.has("chargeId") ? String(fd.get("chargeId") ?? "") || null : undefined;
  if (chargeId) {
    if (payment.direction !== "EINGANG") return fail("Nur Eingänge können einer Sollstellung zugeordnet werden");
    if (!(await prisma.charge.findFirst({ where: { id: chargeId, tenantId: user.tenantId }, select: { id: true } })))
      return fail("Sollstellung nicht gefunden");
  }
  if (documentIds.length) {
    const cnt = await prisma.document.count({ where: { tenantId: user.tenantId, id: { in: documentIds } } });
    if (cnt !== documentIds.length) return fail("Dokument nicht gefunden");
  }

  // Überzahlung: Teilbetrag als eigene Buchung einer weiteren Sollstellung zuordnen (#106)
  const splitAmount = Number(String(fd.get("splitAmount") ?? "").replace(",", ".")) || 0;
  const splitChargeId = String(fd.get("splitChargeId") ?? "");
  if (splitAmount) {
    if (payment.direction !== "EINGANG") return fail("Nur Eingänge lassen sich aufteilen");
    if (!splitChargeId) return fail("Sollstellung für den Teilbetrag wählen");
    if (splitAmount < 0 || splitAmount >= Number(payment.amount)) return fail("Teilbetrag muss kleiner als der Betrag der Buchung sein");
    if (!(await prisma.charge.findFirst({ where: { id: splitChargeId, tenantId: user.tenantId }, select: { id: true } })))
      return fail("Sollstellung nicht gefunden");
  }

  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.update({
      where: { id: payment.id },
      data: {
        note, chargeId, documents: { set: documentIds.map((docId) => ({ id: docId })) },
        ...(splitAmount ? { amount: { decrement: splitAmount } } : {}),
      },
    });
    if (splitAmount)
      await tx.payment.create({
        data: {
          tenantId: user.tenantId, accountId: p.accountId, chargeId: splitChargeId, date: p.date, amount: splitAmount,
          direction: p.direction, reference: p.reference, counterparty: p.counterparty, counterpartyIban: p.counterpartyIban,
          splitFromId: payment.splitFromId ?? payment.id,
        },
      });
  });
  return done();
}

// --- SEPA-Mandat ---
export async function createMandate(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const r = mandateSchema.safeParse(Object.fromEntries(fd));
  if (!r.success) return fail(r.error.issues[0]?.message);
  const p = await prisma.person.findFirst({ where: { id: r.data.personId, tenantId: user.tenantId }, select: { id: true } });
  if (!p) return fail("Person nicht gefunden");
  await prisma.sepaMandate.create({ data: { ...r.data, tenantId: user.tenantId } });
  return done();
}
export async function deleteMandate(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.sepaMandate.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

// --- camt.053 Bankimport: Duplikate überspringen, Eingänge nur bei passendem Zahler zuordnen (#92) ---
export async function importCamt(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Keine Datei");
  const r = await importCamtStatement(user.tenantId, String(fd.get("accountId") ?? "") || null, await file.text());
  if ("error" in r) return fail(r.error);
  revalidatePath("/", "layout");
  return { ok: true, error: `${r.imported} Buchungen übernommen, ${r.skipped} schon vorhanden, ${r.matched} zugeordnet` };
}

// --- Mahnung: nächste Stufe für überfällige Sollstellung ---
const DUNNING_FEE: Record<number, number> = { 1: 0, 2: 5, 3: 10 };
const DUNNING_MIN_DAYS = 14; // Mindestabstand zwischen zwei Mahnstufen
export async function createDunning(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const chargeId = String(fd.get("chargeId") ?? "");
  const charge = await prisma.charge.findFirst({
    where: { id: chargeId, tenantId: user.tenantId },
    include: { dunnings: { orderBy: { date: "desc" }, take: 1 } },
  });
  if (!charge) return fail("Sollstellung nicht gefunden");

  // Nächste Stufe erst nach Ablauf der Frist seit der letzten Mahnung.
  const last = charge.dunnings[0];
  if (last) {
    const days = Math.floor((Date.now() - last.date.getTime()) / 86_400_000);
    if (days < DUNNING_MIN_DAYS) {
      const remaining = DUNNING_MIN_DAYS - days;
      return {
        error: `Letzte Mahnung vor ${days} Tag(en) erstellt. Nächste Mahnstufe frühestens in ${remaining} Tag(en) möglich.`,
      };
    }
  }

  const level = Math.min((last?.level ?? 0) + 1, 3);
  await prisma.dunningNotice.create({
    data: { tenantId: user.tenantId, chargeId, level, fee: DUNNING_FEE[level] ?? 0 },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Mahnung als PDF an den Mieter mailen (Entwurf im Postausgang) + Ablage ---
export async function emailDunning(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const chargeId = String(fd.get("chargeId") ?? "");
  const res = await dunningFor(user.tenantId, chargeId);
  if (!res) return fail("Sollstellung nicht gefunden");
  const { lease, property, renter, total } = res;
  if (!renter?.email) return fail("Kein Mieter mit E-Mail-Adresse hinterlegt.");
  const title = res.doc.title;
  const pdf = res.pdf();
  const name = `${title} - ${lease.unit.label}.pdf`;
  const storageKey = await saveFile(pdf, name);
  const doc = await prisma.document.create({
    data: {
      tenantId: user.tenantId,
      propertyId: property.id,
      name,
      category: "SONSTIGES",
      mime: "application/pdf",
      size: pdf.length,
      storageKey,
    },
  });
  const msg = await prisma.emailMessage.create({
    data: {
      tenantId: user.tenantId,
      toAddress: renter.email,
      subject: `${title} · ${property.name}`,
      body: `Sehr geehrte/r ${renter.firstName} ${renter.lastName},\n\nanbei ${title.toLowerCase()} über ${money(total, "de", res.input.currency)}.\n\nMit freundlichen Grüßen\n${property.tenant.name}`,
      status: "ENTWURF",
      attachments: { create: [{ documentId: doc.id }] },
    },
  });
  await audit(user, "CREATE", "EmailMessage", msg.id, `${title} ${lease.unit.label}`);
  const notice = await queueEmails(user.tenantId, [msg.id], user);
  revalidatePath("/", "layout");
  return { ok: true, notice };
}
