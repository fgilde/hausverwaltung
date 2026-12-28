"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { CostType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import {
  PARTNER_ENTRY_TYPES,
  activeAt,
  bankDirectionFor,
  distributeByShare,
  openCallId,
  shareOverflow,
  type PartnerEntryType,
} from "@/lib/partners";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const day = (v: FormDataEntryValue | null) => {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(+d) ? null : d;
};
const amountOf = (v: FormDataEntryValue | null) => {
  const n = parseDecimal(str(v));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};
function done(): ActionState {
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Beteiligten anlegen oder ändern; Summe gleichzeitig gültiger Anteile höchstens 100 %. */
export async function savePartner(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const id = str(fd.get("id"));
  const propertyId = str(fd.get("propertyId"));
  const personId = str(fd.get("personId"));
  const share = parseDecimal(str(fd.get("share")));
  const validFrom = str(fd.get("validFrom")) ? day(fd.get("validFrom")) : null;
  const validTo = str(fd.get("validTo")) ? day(fd.get("validTo")) : null;
  if (!(share > 0 && share <= 100))
    return { error: "Anteil muss zwischen 0 und 100 % liegen" };
  if (
    (str(fd.get("validFrom")) && !validFrom) ||
    (str(fd.get("validTo")) && !validTo)
  )
    return { error: "Ungültiges Datum" };
  if (validFrom && validTo && validTo < validFrom)
    return { error: "„Bis“ liegt vor „ab“" };
  const [property, person] = await Promise.all([
    prisma.property.findFirst({
      where: { id: propertyId, tenantId: user.tenantId },
      select: { id: true },
    }),
    prisma.person.findFirst({
      where: { id: personId, tenantId: user.tenantId },
      select: { id: true },
    }),
  ]);
  if (!property || !person)
    return { error: "Objekt oder Person nicht gefunden" };
  const others = await prisma.propertyPartner.findMany({
    where: {
      propertyId,
      tenantId: user.tenantId,
      NOT: id ? { id } : undefined,
    },
  });
  const over = shareOverflow([
    ...others.map((o) => ({
      share: Number(o.share),
      validFrom: o.validFrom,
      validTo: o.validTo,
    })),
    { share, validFrom, validTo },
  ]);
  if (over)
    return {
      error: `Anteile ergeben zusammen ${String(over.total).replace(".", ",")} % (mehr als 100 %)`,
    };
  const data = {
    personId,
    share,
    validFrom,
    validTo,
    note: str(fd.get("note")) || null,
  };
  if (id) {
    const r = await prisma.propertyPartner.updateMany({
      where: { id, tenantId: user.tenantId, propertyId },
      data,
    });
    if (!r.count) return { error: "Nicht gefunden" };
  } else {
    await prisma.propertyPartner.create({
      data: { ...data, tenantId: user.tenantId, propertyId },
    });
  }
  return done();
}

export async function deletePartner(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.propertyPartner.deleteMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  revalidatePath("/", "layout");
}

/**
 * Buchung auf dem Gesellschafterkonto erfassen. Eine Auslage kann zugleich als Kostenposition des
 * Objekts erfasst werden (die Kosten sind ja angefallen).
 */
export async function addPartnerEntry(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const type = str(fd.get("type")) as PartnerEntryType;
  if (!PARTNER_ENTRY_TYPES.includes(type))
    return { error: "Ungültige Buchungsart" };
  const amount = amountOf(fd.get("amount"));
  const date = day(fd.get("date"));
  if (!amount || !date) return { error: "Betrag und Datum sind Pflicht" };
  const partner = await prisma.propertyPartner.findFirst({
    where: { id: str(fd.get("partnerId")), tenantId: user.tenantId },
  });
  if (!partner) return { error: "Gesellschafter nicht gefunden" };
  const note = str(fd.get("note")) || null;
  const costType = str(fd.get("costType"));
  await prisma.$transaction(async (tx) => {
    const cost =
      type === "AUSLAGE" && costType
        ? await tx.costEntry.create({
            data: {
              tenantId: user.tenantId,
              propertyId: partner.propertyId,
              year: date.getUTCFullYear(),
              type: costType as CostType,
              amount,
              method: "AREA",
              umlagefaehig: fd.get("umlagefaehig") === "1",
              note: note ? `Auslage: ${note}` : "Auslage eines Gesellschafters",
            },
          })
        : null;
    await tx.partnerEntry.create({
      data: {
        tenantId: user.tenantId,
        partnerId: partner.id,
        date,
        type,
        amount,
        note,
        costEntryId: cost?.id ?? null,
        callId: await callForContribution(tx, partner.id, type),
      },
    });
  });
  return done();
}

/** Einlage dem ältesten offenen Kapitalabruf des Gesellschafters zuordnen (#311), sonst ohne Abruf. */
async function callForContribution(db: Pick<typeof prisma, "partnerEntry">, partnerId: string, type: PartnerEntryType) {
  if (type !== "EINLAGE") return null;
  const entries = await db.partnerEntry.findMany({
    where: { partnerId, callId: { not: null } },
    select: { type: true, amount: true, callId: true, date: true },
  });
  return openCallId(entries);
}

/** Buchung löschen; eine daraus entstandene Kostenposition wird mit gelöscht. */
export async function deletePartnerEntry(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const e = await prisma.partnerEntry.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  if (!e) return;
  await prisma.$transaction([
    prisma.partnerEntry.delete({ where: { id: e.id } }),
    ...(e.costEntryId
      ? [
          prisma.costEntry.deleteMany({
            where: { id: e.costEntryId, tenantId: user.tenantId },
          }),
        ]
      : []),
  ]);
  revalidatePath("/", "layout");
}

/** Kapitalabruf: Betrag nach den am Stichtag gültigen Anteilen als Einlageforderung je Gesellschafter. */
export async function capitalCall(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const amount = amountOf(fd.get("amount"));
  const date = day(fd.get("date"));
  if (!amount || !date) return { error: "Betrag und Stichtag sind Pflicht" };
  const partners = (
    await prisma.propertyPartner.findMany({
      where: { propertyId: str(fd.get("propertyId")), tenantId: user.tenantId },
      orderBy: { createdAt: "asc" },
    })
  ).filter((p) => activeAt(p, date));
  if (!partners.length)
    return { error: "Am Stichtag sind keine Gesellschafter beteiligt" };
  const parts = distributeByShare(
    amount,
    partners.map((p) => ({ id: p.id, share: Number(p.share) })),
  );
  const callId = randomUUID();
  const note = str(fd.get("note")) || "Kapitalabruf";
  await prisma.partnerEntry.createMany({
    data: parts
      .filter((x) => x.amount > 0)
      .map((x) => ({
        tenantId: user.tenantId,
        partnerId: x.partner.id,
        date,
        type: "FORDERUNG" as const,
        amount: x.amount,
        note,
        callId,
      })),
  });
  return done();
}

/** Bankbuchung ohne Sollstellung als Einlage, Erstattung oder Entnahme eines Gesellschafters zuordnen. */
export async function assignPaymentToPartner(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const type = str(fd.get("type")) as PartnerEntryType;
  const direction = PARTNER_ENTRY_TYPES.includes(type)
    ? bankDirectionFor(type)
    : null;
  if (!direction) return { error: "Ungültige Buchungsart" };
  const [payment, partner] = await Promise.all([
    prisma.payment.findFirst({
      where: { id: str(fd.get("paymentId")), tenantId: user.tenantId },
      include: { partnerEntry: true, splits: { select: { id: true } } },
    }),
    prisma.propertyPartner.findFirst({
      where: { id: str(fd.get("partnerId")), tenantId: user.tenantId },
    }),
  ]);
  if (!payment || !partner) return { error: "Nicht gefunden" };
  if (payment.chargeId || payment.splits.length || payment.splitFromId)
    return { error: "Die Buchung ist schon einer Sollstellung zugeordnet" };
  if (payment.partnerEntry)
    return { error: "Die Buchung ist schon einem Gesellschafter zugeordnet" };
  if (payment.direction !== direction)
    return {
      error:
        direction === "EINGANG"
          ? "Eine Einlage muss ein Eingang sein"
          : "Erstattung und Entnahme müssen Ausgänge sein",
    };
  await prisma.partnerEntry.create({
    data: {
      tenantId: user.tenantId,
      partnerId: partner.id,
      date: payment.date,
      type,
      amount: payment.amount,
      note: str(fd.get("note")) || payment.reference || null,
      paymentId: payment.id,
      callId: await callForContribution(prisma, partner.id, type),
    },
  });
  return done();
}
