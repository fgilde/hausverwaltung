"use server";

import { revalidatePath } from "next/cache";
import type { AllocationMethodDb, CostType, Payment, Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";
import { chargeOpen, chargePaid, isSmallRest } from "@/lib/charge-open";
import { date, money } from "@/lib/format";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { assignPayment } from "@/lib/payment-edit";
import { generateLeaseCharges } from "@/lib/api-ops";
import { payerMatches } from "@/lib/bank-booking";
import { ibanKey } from "@/lib/payment-suggest";
import { unassignPayment } from "@/server/payment-unassign";
import { accountChoice, parseAccountChoice, parseKey } from "@/lib/cost-account";
import { splitFits } from "@/lib/cost-split";
import { parseDue } from "@/lib/flag-due";
import { KEY_METHODS } from "@/server/key-fields";
import { lockUnbooked, prepareCostLines, type CostLine } from "@/server/cost-lines";
import { resolveAccountDefault } from "@/server/cost-types";
import { assignPaymentToPartner } from "@/server/actions/partners";

// Umsatz-Assistent: jede Aktion ordnet zu und markiert als geprüft; die Oberfläche geht zum nächsten Umsatz.

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

export type ReviewResult = { error: string } | { ok: true; info?: string };

function back(_fd: FormData, error?: string): ReviewResult {
  revalidatePath("/", "layout");
  return error ? { error } : { ok: true };
}

async function paymentOf(tenantId: string, fd: FormData) {
  return prisma.payment.findFirst({ where: { id: str(fd.get("paymentId")), tenantId, splitFromId: null } });
}

/** Markierung „Zur Prüfung“ beim Buchen: gesetzt mit `flag=1` samt Wiedervorlage, sonst erledigt; die Notiz bleibt stehen. */
const flagData = (fd: FormData) =>
  str(fd.get("flag")) === "1"
    ? { flaggedAt: new Date(), flagNote: str(fd.get("flagNote")) || null, flagDueAt: parseDue(str(fd.get("flagDue"))) }
    : { flaggedAt: null, flagDueAt: null };

const reviewed = (id: string, fd: FormData) => prisma.payment.update({ where: { id }, data: { reviewedAt: new Date(), skippedAt: null, ...flagData(fd) } });

/** Passt so (automatische Zuordnung bestätigt) bzw. ohne Zuordnung erledigt, optional mit Notiz. */
export async function reviewDone(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  if (p.reviewedAt) return back(fd); // schon erledigt: Zeitpunkt und Markierung bleiben (Enter in „Erledigt“)
  const note = str(fd.get("note"));
  await prisma.payment.update({ where: { id: p.id }, data: { reviewedAt: new Date(), skippedAt: null, ...flagData(fd), ...(note ? { note } : {}) } });
  return back(fd);
}

/** Automatisch übernommene Umsätze bestätigen: angehakte (ids) bzw. alle aus der Liste (all). */
export async function confirmAutoAssigned(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const ids = fd.getAll("id").map(String).filter(Boolean);
  const all = str(fd.get("all")) === "1";
  await prisma.payment.updateMany({
    where: { tenantId: user.tenantId, reviewedAt: null, skippedAt: null, flaggedAt: null, autoAssigned: true, expectedAmount: null, ...(all ? {} : { id: { in: ids } }) },
    data: { reviewedAt: new Date() },
  });
  return back(fd);
}

/** Abweichender Betrag ist der neue Normalfall (z. B. Erhöhung): Erwartung der Regel anpassen und bestätigen. */
export async function acceptNewAmount(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  await prisma.$transaction([
    ...(p.expenseRuleId ? [prisma.expenseRule.update({ where: { id: p.expenseRuleId }, data: { expectedAmount: p.amount } })] : []),
    ...(p.contractId ? [prisma.contract.update({ where: { id: p.contractId }, data: { amount: p.amount } })] : []),
    prisma.payment.update({ where: { id: p.id }, data: { expectedAmount: null, reviewedAt: new Date(), ...flagData(fd) } }),
  ]);
  return back(fd);
}

/** Überspringen: bleibt offen, aber zurückgestellt; `resume=1` nimmt ihn wieder auf. */
export async function reviewSkip(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p || p.reviewedAt) return back(fd, "Buchung nicht gefunden");
  await prisma.payment.update({ where: { id: p.id }, data: { skippedAt: str(fd.get("resume")) === "1" ? null : new Date() } });
  return back(fd);
}

/** „Zur Prüfung“ markieren (`flag=1`, auch zum Ändern von Notiz und Wiedervorlage) bzw. geprüft; ob gebucht ist, bleibt unberührt. */
export async function reviewFlag(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const flag = flagData(fd);
  await prisma.payment.update({ where: { id: p.id }, data: { ...flag, ...(flag.flaggedAt && p.flaggedAt ? { flaggedAt: p.flaggedAt } : {}), skippedAt: null } });
  return back(fd);
}

/** Zuordnung lösen bzw. letzten Schritt zurücknehmen: der Umsatz ist wieder offen. */
export async function reviewUndo(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const r = await unassignPayment(user.tenantId, str(fd.get("paymentId")));
  return back(fd, "error" in r ? r.error : undefined);
}

/**
 * Mieteingang auf die Posten eines Vertrags buchen. `rows` = [{id, amount}]; Zeilen „new:JJJJ-MM:TYP“ erzeugen
 * zuerst die fehlende Sollstellung des Monats. Eine noch unbekannte IBAN wird beim Mieter gespeichert.
 */
export async function reviewRent(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const { tenantId } = user;
  const p = await paymentOf(tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  if (p.direction !== "EINGANG") return back(fd, "Nur Eingänge können einer Sollstellung zugeordnet werden");
  if (await prisma.costEntry.count({ where: { paymentId: p.id } })) return back(fd, "Die Buchung hat schon eine Kostenposition");
  const target = str(fd.get("leaseId"));
  const area = target.startsWith("area:") ? target.slice(5) : null;
  let rows: { id: string; amount: number }[];
  try {
    rows = (JSON.parse(str(fd.get("rows"))) as { id: unknown; amount: unknown }[]).map((r) => ({ id: String(r.id), amount: Number(r.amount) })).filter((r) => r.amount > 0);
  } catch {
    return back(fd, "Ungültige Eingabe");
  }
  if (!rows.length) return back(fd, "Keinen Betrag zugeordnet");
  const total = Number(p.amount) + Number((await prisma.payment.aggregate({ where: { splitFromId: p.id }, _sum: { amount: true } }))._sum.amount ?? 0);
  // vor dem Anlegen von Sollstellungen prüfen
  if (rows.reduce((s, r) => s + r.amount, 0) > total + 0.004) return back(fd, "Die zugeordneten Beträge übersteigen den Betrag der Buchung");
  const allocations: { chargeId: string; amount: number }[] = [];
  for (const r of rows) {
    const m = /^new:(\d{4})-(\d{2}):(MIETE|NEBENKOSTEN)$/.exec(r.id);
    if (!m) {
      allocations.push({ chargeId: r.id, amount: r.amount });
      continue;
    }
    const [y, mo] = [Number(m[1]), Number(m[2]) - 1];
    const first = new Date(Date.UTC(y, mo, 1));
    await generateLeaseCharges(tenantId, first, new Date(Date.UTC(y, mo + 1, 0)), new Date(Date.UTC(y, mo, 3)), target);
    const c = await prisma.charge.findFirst({ where: { tenantId, leaseId: target, period: first, type: m[3] as "MIETE" | "NEBENKOSTEN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!c) return back(fd, "Sollstellung konnte nicht angelegt werden");
    allocations.push({ chargeId: c.id, amount: r.amount });
  }
  const own = await prisma.charge.count({ where: { tenantId, id: { in: allocations.map((a) => a.chargeId) }, ...(area ? { areaAllocationId: area } : { leaseId: target }) } });
  if (own !== new Set(allocations.map((a) => a.chargeId)).size) return back(fd, "Sollstellung gehört nicht zum Vertrag");
  const r = await assignPayment(tenantId, p.id, allocations);
  if ("error" in r) return back(fd, r.error);
  await prisma.payment.update({ where: { id: p.id }, data: { reviewedAt: new Date(), skippedAt: null, ...flagData(fd), expectedAmount: null } });
  const waived = str(fd.get("waive")) === "1" ? await waiveRentRest(user, p.id, total, allocations.map((a) => a.chargeId)) : null;
  if (waived === false) return { ...back(fd), info: "Gebucht. Der Rest ist nicht gering und bleibt offen." } as ReviewResult;
  const learned = area ? null : await learnIban(tenantId, target, p.counterparty, p.counterpartyIban);
  return { ...back(fd), ...(learned ? { info: learned } : {}) } as ReviewResult;
}

/**
 * Geringer Rest der eben bezahlten Monate wird nicht weiter verfolgt; die Notiz hält Zahlung und Soll fest.
 * false, wenn in einem Monat mehr als ein geringer Rest offen ist: dann bleibt alles offen.
 */
async function waiveRentRest(user: Awaited<ReturnType<typeof requireWriter>>, paymentId: string, paid: number, chargeIds: string[]): Promise<boolean> {
  const { tenantId } = user;
  const touched = await prisma.charge.findMany({ where: { tenantId, id: { in: chargeIds }, type: { in: ["MIETE", "NEBENKOSTEN"] } }, select: { leaseId: true, areaAllocationId: true, period: true } });
  if (!touched.length) return false;
  const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { date: true } });
  const charges = await prisma.charge.findMany({
    where: { tenantId, type: { in: ["MIETE", "NEBENKOSTEN"] }, OR: touched.map((c) => ({ leaseId: c.leaseId, areaAllocationId: c.areaAllocationId, period: c.period })) },
    select: { id: true, period: true, amount: true, waivedAmount: true, payments: { select: { amount: true } } },
  });
  for (const period of new Set(charges.map((c) => +c.period))) {
    const month = charges.filter((c) => +c.period === period);
    const open = month.reduce((s, c) => s + Math.max(0, chargeOpen(c)), 0);
    if (open > 0.004 && !isSmallRest(open, month.reduce((s, c) => s + Number(c.amount), 0))) return false;
  }
  const rest = charges.filter((c) => chargeOpen(c) > 0.004);
  const sum = rest.reduce((s, c) => s + chargeOpen(c), 0);
  const currency = await getTenantCurrency(tenantId);
  const note = `Zahlung vom ${date(p.date)}: ${money(paid, "de", currency)} statt ${money(paid + sum, "de", currency)}`;
  await prisma.$transaction(rest.map((c) =>
    prisma.charge.update({ where: { id: c.id }, data: { waivedAmount: Number(c.amount) - chargePaid(c), waivedAt: new Date(), waivedNote: note, waivedPaymentId: paymentId } })));
  for (const c of rest) await audit(user, "UPDATE", "Charge", c.id, `Nicht verfolgt: ${note}`);
  return true;
}

/** IBAN des Zahlers beim passenden Mieter speichern, wenn dort noch keine steht und sie sonst niemand hat. */
async function learnIban(tenantId: string, leaseId: string, counterparty: string | null, iban: string | null): Promise<string | null> {
  const key = ibanKey(iban);
  if (!key) return null;
  const renters = await prisma.renter.findMany({ where: { tenantId, leaseId }, select: { person: { select: { id: true, firstName: true, lastName: true, iban: true, accountHolder: true } } } });
  const persons = renters.map((r) => r.person);
  const person = persons.length === 1 ? persons[0] : persons.find((x) => payerMatches({ ...x, iban: null }, counterparty));
  if (!person || person.iban) return null;
  const known = await prisma.person.findMany({ where: { tenantId, iban: { not: null } }, select: { iban: true } });
  if (known.some((x) => ibanKey(x.iban) === key)) return null;
  await prisma.person.update({ where: { id: person.id }, data: { iban: key, ...(person.accountHolder || !counterparty ? {} : { accountHolder: counterparty }) } });
  return `IBAN: ${[person.firstName, person.lastName].filter(Boolean).join(" ")}`;
}

type LineInput = { account: string; place: string; amount: number; measureId: string };

function parseLines(raw: string): LineInput[] | null {
  try {
    const rows = JSON.parse(raw) as Record<string, unknown>[];
    if (!Array.isArray(rows) || !rows.length || rows.length > 50) return null;
    return rows.map((r) => ({ account: String(r.account ?? ""), place: String(r.place ?? ""), amount: Math.round(Number(r.amount) * 100) / 100, measureId: String(r.measureId ?? "") }));
  } catch {
    return null;
  }
}

/**
 * Kosten: Ausgabe als Kostenposition, Eingang als Gutschrift (negativer Betrag, z. B. Erstattung des Versorgers).
 * `lines` = [{account, place, amount, measureId}]: die Teile müssen genau den Betrag der Buchung ergeben. Mit Wohnung:
 * Festanteil nur dieser Wohnung; mit Maßnahme zusätzlich deren Kosten. Optional Regel für künftige gleiche Umsätze.
 */
export async function reviewCost(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const { tenantId } = user;
  const p = await paymentOf(tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  if ((await prisma.costEntry.count({ where: { paymentId: p.id } })) || (await prisma.costBooking.count({ where: { tenantId, paymentId: p.id } })))
    return back(fd, "Die Buchung hat schon eine Kostenposition");
  // eine zugeordnete Mietzahlung darf nicht zusätzlich als Kostenposition landen
  if (p.chargeId || (await prisma.payment.count({ where: { splitFromId: p.id } }))) return back(fd, "Die Buchung ist schon einer Sollstellung zugeordnet");
  const input = parseLines(str(fd.get("lines")));
  if (!input) return back(fd, "Ungültige Eingabe");
  const total = Number(p.amount);
  if (input.length === 1) input[0].amount = total;
  if (input.some((l) => !Number.isFinite(l.amount) || Math.abs(l.amount) < 0.005)) return back(fd, "Betrag fehlt");
  if (!splitFits(total, input.map((l) => l.amount))) return back(fd, "Die Teilbeträge ergeben nicht den Betrag der Buchung");
  const sign = p.direction === "EINGANG" ? -1 : 1;
  const single = input.length === 1;
  const u = str(fd.get("umlagefaehig"));
  const method = str(fd.get("keyMethod"));
  if (method && (method === "KEY" || !(KEY_METHODS as readonly string[]).includes(method))) return back(fd, "Unbekannter Schlüssel");

  const lines: (CostLine & { measureId: string | null })[] = [];
  for (const l of input) {
    // ein Feld „Objekt / Wohnung“: p:<Objekt> oder u:<Wohnung>
    const unitId = l.place.startsWith("u:") ? l.place.slice(2) : null;
    const property = await prisma.property.findFirst({
      where: { tenantId, ...(unitId ? { buildings: { some: { units: { some: { id: unitId } } } } } : { id: l.place.replace(/^p:/, "") }) }, select: { id: true },
    });
    if (!property) return back(fd, "Objekt auswählen");
    const choice = parseAccountChoice(l.account);
    if (!choice) return back(fd, "Kostenart oder Konto auswählen");
    const account = "accountId" in choice ? await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId }, select: { id: true, costType: true } }) : null;
    if ("accountId" in choice && !account) return back(fd, "Konto nicht gefunden");
    if (l.measureId && !(await prisma.unitMeasure.count({ where: { id: l.measureId, tenantId } }))) return back(fd, "Maßnahme nicht gefunden");
    if (l.measureId && sign < 0) return back(fd, "Nur Ausgänge können Kosten einer Maßnahme sein");
    lines.push({
      propertyId: property.id, unitId, costType: account?.costType ?? (choice as { type: CostType }).type, accountId: account?.id ?? null,
      amount: Math.round(l.amount * 100 * sign) / 100, measureId: l.measureId || null,
      ...(single ? { method: method || undefined, umlagefaehig: u === "1" ? true : u === "0" ? false : undefined } : {}),
    });
  }
  const contractId = str(fd.get("contractId")) || null;
  if (contractId && !(await prisma.contract.findFirst({ where: { id: contractId, tenantId }, select: { id: true } }))) return back(fd, "Vertrag nicht gefunden");
  const asRule = fd.get("rule") === "1" && p.direction === "AUSGANG" && !!(p.counterpartyIban || p.counterparty);
  if (asRule && lines.some((l) => l.propertyId !== lines[0].propertyId)) return back(fd, "Eine Regel gilt nur für ein Objekt");

  const note = str(fd.get("note")) || [p.counterparty, p.reference].filter(Boolean).join(" · ").slice(0, 300) || null;
  const book = await prepareCostLines(tenantId, p, lines, note);
  const booked = await prisma.$transaction(async (tx) => {
    if (!(await lockUnbooked(tx, p.id))) return false;
    await book(tx);
    // schon an einer Maßnahme (aus der Akte): durch die gewählten Zeilen ersetzen
    await tx.measureCost.deleteMany({ where: { tenantId, paymentId: p.id } });
    const measures = lines.filter((l) => l.measureId);
    if (measures.length)
      await tx.measureCost.createMany({
        data: measures.map((l) => ({ tenantId, measureId: l.measureId!, date: p.date, amount: l.amount, note: p.counterparty || p.reference || null, paymentId: p.id })),
      });
    const ruleId = asRule ? await saveRule(tx, tenantId, p, lines, contractId, str(fd.get("ruleText")) || null) : null;
    await tx.payment.update({
      where: { id: p.id },
      data: { reviewedAt: new Date(), skippedAt: null, ...flagData(fd), expectedAmount: null, ...(contractId ? { contractId } : {}), ...(ruleId ? { expenseRuleId: ruleId } : {}) },
    });
    return true;
  });
  return back(fd, booked ? undefined : "Die Buchung hat schon eine Kostenposition");
}

/** Regel für künftige gleiche Umsätze; gibt es für dieselbe Erkennung schon eine, wird sie angepasst. */
async function saveRule(tx: Prisma.TransactionClient, tenantId: string, p: Payment, lines: CostLine[], contractId: string | null, matchText: string | null) {
  const [first] = lines;
  const split = lines.length > 1 || !!first.unitId;
  const key = first.method ? parseKey(first.method) : null;
  const match = { matchIban: p.counterpartyIban, matchName: p.counterpartyIban ? null : p.counterparty, matchText };
  const data = {
    propertyId: first.propertyId, costType: first.costType, accountId: first.accountId,
    keyFromAccount: !key, ...(key ? { method: key.method as AllocationMethodDb, keyId: key.keyId } : {}), method2: null, key2Id: null, share1Pct: null,
    umlagefaehig: first.umlagefaehig ?? (await resolveAccountDefault(tenantId, first.propertyId, accountChoice({ accountId: first.accountId, type: first.costType })))?.umlagefaehig !== "false",
    expectedAmount: Number(p.amount), contractId, provisional: false, active: true,
  };
  const parts = split ? lines.map((l, position) => ({ tenantId, position, costType: l.costType, accountId: l.accountId, unitId: l.unitId, amount: l.amount })) : [];
  const old = await tx.expenseRule.findFirst({ where: { tenantId, ...match }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (old) {
    await tx.expenseRulePart.deleteMany({ where: { ruleId: old.id } });
    await tx.expenseRule.update({ where: { id: old.id }, data: { ...data, parts: { create: parts } } });
    return old.id;
  }
  const rule = await tx.expenseRule.create({ data: { tenantId, name: p.counterparty || p.counterpartyIban || "Regel", ...match, ...data, parts: { create: parts } }, select: { id: true } });
  return rule.id;
}

/** Einlage, Entnahme oder Erstattung eines Gesellschafters. */
export async function reviewPartner(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const r = await assignPaymentToPartner({}, fd);
  if (r.error) return back(fd, r.error);
  await reviewed(p.id, fd);
  return back(fd);
}

/**
 * Umbuchung zwischen eigenen Konten. Gegenbuchung: ist auf dem anderen Konto schon ein passender ungeprüfter
 * Umsatz (gleicher Betrag, andere Richtung, ±5 Tage), wird er verknüpft; sonst wird sie angelegt
 * (Konten ohne Bankanbindung, z. B. Kautionskonto als Barkasse).
 */
export async function reviewTransfer(fd: FormData): Promise<ReviewResult> {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const other = await prisma.account.findFirst({ where: { id: str(fd.get("transferAccountId")), tenantId: user.tenantId, NOT: { id: p.accountId ?? "" } } });
  if (!other) return back(fd, "Gegenkonto auswählen");
  const dir = p.direction === "EINGANG" ? "AUSGANG" : "EINGANG";
  const day = 86_400_000;
  const mirror = await prisma.payment.findFirst({
    where: {
      tenantId: user.tenantId, accountId: other.id, direction: dir, amount: p.amount, splitFromId: null, transferAccountId: null,
      // nur ungeprüfte, nicht zugeordnete Buchungen kommen als Gegenbuchung in Frage
      reviewedAt: null, chargeId: null, costEntry: null, costBookings: { none: {} }, splits: { none: {} },
      date: { gte: new Date(p.date.getTime() - 5 * day), lte: new Date(p.date.getTime() + 5 * day) },
    },
    orderBy: { date: "asc" },
  });
  const linked = !!(await prisma.bankLink.findFirst({ where: { tenantId: user.tenantId, accountId: other.id }, select: { id: true } }));
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: p.id }, data: { transferAccountId: other.id, reviewedAt: new Date(), skippedAt: null, ...flagData(fd) } });
    if (mirror) await tx.payment.update({ where: { id: mirror.id }, data: { transferAccountId: p.accountId, reviewedAt: new Date() } });
    else if (!linked)
      await tx.payment.create({
        data: {
          tenantId: user.tenantId, accountId: other.id, transferAccountId: p.accountId, direction: dir, date: p.date,
          amount: p.amount, reference: p.reference, counterparty: p.counterparty, note: "Umbuchung", reviewedAt: new Date(),
        },
      });
  });
  return back(fd);
}
