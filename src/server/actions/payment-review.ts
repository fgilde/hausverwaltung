"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import type { AllocationMethodDb, CostType, S35aKind } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { assignPayment } from "@/lib/payment-edit";
import { parseAccountChoice, parseKey } from "@/lib/cost-account";
import { resolveAccountDefault } from "@/server/cost-types";
import { billingYearOf } from "@/lib/billing-period";
import { assignPaymentToPartner } from "@/server/actions/partners";
import { addMeasureCost } from "@/server/actions/unit-file";

// Umsatz-Assistent: jede Aktion ordnet zu, markiert als geprüft und lädt den nächsten Umsatz.

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

async function back(fd: FormData, err?: string): Promise<never> {
  const q = new URLSearchParams();
  const skip = str(fd.get("skip"));
  if (skip) q.set("skip", skip);
  if (err) {
    q.set("err", err);
    q.set("at", str(fd.get("paymentId")));
  }
  revalidatePath("/", "layout");
  redirect(`/${await getLocale()}/finances/review${q.size ? `?${q}` : ""}`);
}

async function paymentOf(tenantId: string, fd: FormData) {
  return prisma.payment.findFirst({ where: { id: str(fd.get("paymentId")), tenantId, splitFromId: null } });
}

const reviewed = (id: string) => prisma.payment.update({ where: { id }, data: { reviewedAt: new Date() } });

/** Passt so (automatische Zuordnung bestätigt) bzw. ohne Zuordnung erledigt, optional mit Notiz. */
export async function reviewDone(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const note = str(fd.get("note"));
  await prisma.payment.update({ where: { id: p.id }, data: { reviewedAt: new Date(), ...(note ? { note } : {}) } });
  return back(fd);
}

/** Automatisch übernommene Umsätze bestätigen: angehakte (ids) bzw. alle aus der Liste (all). */
export async function confirmAutoAssigned(fd: FormData) {
  const user = await requireWriter();
  const ids = fd.getAll("id").map(String).filter(Boolean);
  const all = str(fd.get("all")) === "1";
  await prisma.payment.updateMany({
    where: { tenantId: user.tenantId, reviewedAt: null, autoAssigned: true, expectedAmount: null, ...(all ? {} : { id: { in: ids } }) },
    data: { reviewedAt: new Date() },
  });
  revalidatePath("/", "layout");
  redirect(`/${await getLocale()}/finances/review/auto`);
}

/** Abweichender Betrag ist der neue Normalfall (z. B. Erhöhung): Erwartung der Regel anpassen und bestätigen. */
export async function acceptNewAmount(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  await prisma.$transaction([
    ...(p.expenseRuleId ? [prisma.expenseRule.update({ where: { id: p.expenseRuleId }, data: { expectedAmount: p.amount } })] : []),
    ...(p.contractId ? [prisma.contract.update({ where: { id: p.contractId }, data: { amount: p.amount } })] : []),
    prisma.payment.update({ where: { id: p.id }, data: { expectedAmount: null, reviewedAt: new Date() } }),
  ]);
  return back(fd);
}

/** Überspringen: bleibt ungeprüft, kommt beim nächsten Aufruf wieder. */
export async function reviewSkip(fd: FormData) {
  await requireWriter();
  const ids = [...new Set([...str(fd.get("skip")).split(",").filter(Boolean), str(fd.get("paymentId"))])];
  fd.set("skip", ids.join(","));
  return back(fd);
}

/** Eingang auf Sollstellungen: angehakte Sollstellungen in Reihenfolge, je höchstens der offene Betrag. */
export async function reviewCharges(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const ids = fd.getAll("chargeId").map(String).filter(Boolean);
  if (!ids.length) return back(fd, "Sollstellung auswählen");
  const charges = await prisma.charge.findMany({
    where: { tenantId: user.tenantId, id: { in: ids } },
    select: { id: true, amount: true, payments: { where: { NOT: { OR: [{ id: p.id }, { splitFromId: p.id }] } }, select: { amount: true } } },
  });
  // Betrag laut Bank = Buchung + bereits abgespaltene Teilbeträge (#106)
  let rest = Number(p.amount) + Number((await prisma.payment.aggregate({ where: { splitFromId: p.id }, _sum: { amount: true } }))._sum.amount ?? 0);
  const allocations: { chargeId: string; amount: number }[] = [];
  for (const id of ids) {
    const c = charges.find((x) => x.id === id);
    if (!c || rest <= 0.004) continue;
    const open = Number(c.amount) - c.payments.reduce((s, x) => s + Number(x.amount), 0);
    const amount = Math.round(Math.min(Math.max(open, 0), rest) * 100) / 100;
    if (amount <= 0) continue;
    allocations.push({ chargeId: c.id, amount });
    rest -= amount;
  }
  if (!allocations.length) return back(fd, "Die gewählten Sollstellungen sind schon bezahlt");
  const r = await assignPayment(user.tenantId, p.id, allocations);
  if ("error" in r) return back(fd, r.error);
  await reviewed(p.id);
  return back(fd);
}

/**
 * Kosten: Ausgabe als Kostenposition, Eingang als Gutschrift (negativer Betrag, z. B. Erstattung des Versorgers).
 * Mit Wohnung: Festanteil nur dieser Wohnung. Optional Regel für künftige Umsätze desselben Empfängers.
 */
export async function reviewCost(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  if (await prisma.costEntry.findFirst({ where: { paymentId: p.id }, select: { id: true } })) return back(fd, "Die Buchung hat schon eine Kostenposition");
  // eine zugeordnete Mietzahlung darf nicht zusätzlich als Kostenposition landen
  if (p.chargeId || (await prisma.payment.count({ where: { splitFromId: p.id } }))) return back(fd, "Die Buchung ist schon einer Sollstellung zugeordnet");
  const property = await prisma.property.findFirst({ where: { id: str(fd.get("propertyId")), tenantId: user.tenantId }, select: { id: true, billingStartMonth: true } });
  if (!property) return back(fd, "Objekt auswählen");
  const choiceRaw = str(fd.get("account"));
  const choice = parseAccountChoice(choiceRaw);
  if (!choice) return back(fd, "Kostenart oder Konto auswählen");
  let type: CostType;
  let accountId: string | null = null;
  if ("accountId" in choice) {
    const a = await prisma.costAccount.findFirst({ where: { id: choice.accountId, tenantId: user.tenantId }, select: { id: true, costType: true } });
    if (!a) return back(fd, "Konto nicht gefunden");
    type = a.costType;
    accountId = a.id;
  } else type = choice.type as CostType;
  const unitId = str(fd.get("unitId"));
  const unit = unitId
    ? await prisma.unit.findFirst({ where: { id: unitId, tenantId: user.tenantId, building: { propertyId: property.id } }, select: { id: true } })
    : null;
  if (unitId && !unit) return back(fd, "Die Wohnung gehört nicht zum Objekt");
  const contractId = str(fd.get("contractId")) || null;
  if (contractId && !(await prisma.contract.findFirst({ where: { id: contractId, tenantId: user.tenantId }, select: { id: true } }))) {
    return back(fd, "Vertrag nicht gefunden");
  }
  // Vorgaben laut Kontenplan bzw. Objekt (Schlüssel, Umlagefähigkeit, § 35a); Formular übersteuert
  const d = await resolveAccountDefault(user.tenantId, property.id, choiceRaw);
  const u = str(fd.get("umlagefaehig"));
  const umlagefaehig = u === "1" ? true : u === "0" ? false : d?.umlagefaehig !== "false";
  const chosen = parseKey(str(fd.get("keyMethod")));
  const k1 = chosen ?? parseKey(d?.method ?? "");
  const k2 = chosen ? null : parseKey(d?.method2 ?? "");
  const amount = Number(p.amount) * (p.direction === "EINGANG" ? -1 : 1);
  const keys = unit
    ? { method: "CUSTOM" as AllocationMethodDb, keyId: null, method2: null, key2Id: null, share1Pct: null }
    : {
        method: (k1?.method ?? "AREA") as AllocationMethodDb, keyId: k1?.keyId ?? null,
        method2: (k2?.method ?? null) as AllocationMethodDb | null, key2Id: k2?.keyId ?? null, share1Pct: k2 ? Number(d?.share1Pct ?? 50) : null,
      };
  const pct = d?.s35aKind ? Number(d.s35aPct ?? 100) : null;
  const s35a = d?.s35aKind ? { s35aKind: d.s35aKind as S35aKind, s35aAmount: pct != null && pct < 100 ? Math.round(amount * pct) / 100 : null } : {};
  const note = str(fd.get("note")) || [p.counterparty, p.reference].filter(Boolean).join(" · ").slice(0, 300) || null;
  await prisma.$transaction(async (tx) => {
    await tx.costEntry.create({
      data: {
        tenantId: user.tenantId,
        propertyId: property.id,
        year: billingYearOf(p.date, property.billingStartMonth),
        type,
        accountId,
        amount,
        ...keys,
        ...s35a,
        umlagefaehig,
        note,
        paymentId: p.id,
        ...(unit ? { unitShares: { create: [{ unitId: unit.id, value: amount }] } } : {}),
      },
    });
    let ruleId: string | null = null;
    if (fd.get("rule") === "1" && (p.counterpartyIban || p.counterparty)) {
      // künftige Umsätze desselben Empfängers: Schlüssel laut Konto, Betrag als Erwartung (Abweichungen melden)
      const rule = await tx.expenseRule.create({
        data: {
          tenantId: user.tenantId,
          name: p.counterparty || p.counterpartyIban || "Regel",
          propertyId: property.id,
          costType: type,
          accountId,
          keyFromAccount: !chosen && !unit,
          ...(chosen && !unit ? { method: keys.method, keyId: keys.keyId } : {}),
          umlagefaehig,
          matchIban: p.counterpartyIban,
          matchName: p.counterpartyIban ? null : p.counterparty,
          expectedAmount: Math.abs(amount),
          contractId,
        },
        select: { id: true },
      });
      ruleId = rule.id;
    }
    await tx.payment.update({
      where: { id: p.id },
      data: { reviewedAt: new Date(), expectedAmount: null, ...(contractId ? { contractId } : {}), ...(ruleId ? { expenseRuleId: ruleId } : {}) },
    });
  });
  return back(fd);
}

/** Ausgabe als Kosten einer Maßnahme (Wohnungs- bzw. Hausakte). */
export async function reviewMeasure(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const r = await addMeasureCost({}, fd);
  if (r.error) return back(fd, r.error);
  await reviewed(p.id);
  return back(fd);
}

/** Einlage, Entnahme oder Erstattung eines Gesellschafters. */
export async function reviewPartner(fd: FormData) {
  const user = await requireWriter();
  const p = await paymentOf(user.tenantId, fd);
  if (!p) return back(fd, "Buchung nicht gefunden");
  const r = await assignPaymentToPartner({}, fd);
  if (r.error) return back(fd, r.error);
  await reviewed(p.id);
  return back(fd);
}

/**
 * Umbuchung zwischen eigenen Konten. Gegenbuchung: ist auf dem anderen Konto schon ein passender ungeprüfter
 * Umsatz (gleicher Betrag, andere Richtung, ±5 Tage), wird er verknüpft; sonst wird sie angelegt
 * (Konten ohne Bankanbindung, z. B. Kautionskonto als Barkasse).
 */
export async function reviewTransfer(fd: FormData) {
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
      reviewedAt: null, chargeId: null, costEntry: null, splits: { none: {} },
      date: { gte: new Date(p.date.getTime() - 5 * day), lte: new Date(p.date.getTime() + 5 * day) },
    },
    orderBy: { date: "asc" },
  });
  const linked = !!(await prisma.bankLink.findFirst({ where: { tenantId: user.tenantId, accountId: other.id }, select: { id: true } }));
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: p.id }, data: { transferAccountId: other.id, reviewedAt: new Date() } });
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
