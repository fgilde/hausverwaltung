"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { linkInvoice } from "@/lib/invoice-match";
import type { ActionState } from "@/lib/schemas";

// Belege per Mail: offene Rechnungen.

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();

/** Rechnung ohne Umsatz als erledigt markieren (z. B. bar bezahlt, Gutschrift) bzw. wieder öffnen. */
export async function setInvoiceDone(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.document.updateMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
    data: { invoiceDoneAt: fd.get("done") === "1" ? new Date() : null },
  });
  revalidatePath("/", "layout");
}

const day = (v: FormDataEntryValue | null) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? new Date(`${str(v)}T00:00:00Z`) : null);
const money = (v: FormDataEntryValue | null) => {
  const s = str(v).replace(/\s|€/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/**
 * Rechnung „Bezahlt …“ (nicht über das Bankkonto):
 * - account: Zahlung von Hand (bar/anderes Konto), landet „Zur Prüfung“ und wird dort gebucht
 * - partner: privat ausgelegt von einem Gesellschafter → Auslage samt Kostenposition, Rechnung als Beleg
 * - done: ohne Zahlung erledigt (verrechnet, Gutschrift)
 */
export async function markInvoicePaid(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const t = user.tenantId;
  const doc = await prisma.document.findFirst({
    where: { id: str(fd.get("id")), tenantId: t },
    select: { id: true, name: true, propertyId: true, invoiceNo: true, invoiceRef: true, invoiceSeller: true, invoiceIban: true, invoiceFrom: true, invoiceTo: true },
  });
  if (!doc) return { error: "Rechnung nicht gefunden" };
  const mode = str(fd.get("mode"));
  if (mode === "done") {
    await prisma.document.update({ where: { id: doc.id }, data: { invoiceDoneAt: new Date() } });
    revalidatePath("/", "layout");
    return { ok: true };
  }
  if (mode === "payment") {
    const paymentId = str(fd.get("paymentId"));
    const ok = (await prisma.payment.count({ where: { id: paymentId, tenantId: t, direction: "AUSGANG" } })) > 0 && (await linkInvoice(t, paymentId, doc.id, true));
    if (!ok) return { error: "Kontobewegung wählen" };
    await audit(user, "UPDATE", "Payment", paymentId, `${doc.invoiceNo ? `Rechnung ${doc.invoiceNo}` : doc.name} als Beleg angehängt`);
    revalidatePath("/", "layout");
    return { ok: true };
  }
  const date = day(fd.get("date"));
  const amount = money(fd.get("amount"));
  if (!date || !amount) return { error: "Datum und Betrag angeben" };
  const label = doc.invoiceNo ? `Rechnung ${doc.invoiceNo}` : doc.name;

  if (mode === "account") {
    const account = await prisma.account.findFirst({ where: { id: str(fd.get("accountId")), tenantId: t }, select: { id: true } });
    if (!account) return { error: "Konto wählen" };
    const p = await prisma.payment.create({
      data: {
        tenantId: t, accountId: account.id, date, amount, direction: "AUSGANG",
        counterparty: doc.invoiceSeller, counterpartyIban: doc.invoiceIban, reference: doc.invoiceRef ?? label,
        note: "Von Hand erfasst", flaggedAt: new Date(), flagNote: `Bezahlt per Hand – ${label}`,
        documents: { connect: { id: doc.id } },
      },
    });
    await audit(user, "CREATE", "Payment", p.id, `${label} von Hand bezahlt`);
  } else if (mode === "partner") {
    const partner = await prisma.propertyPartner.findFirst({ where: { id: str(fd.get("partnerId")), tenantId: t }, select: { id: true, propertyId: true } });
    if (!partner) return { error: "Gesellschafter wählen" };
    const choice = str(fd.get("account"));
    const acc = choice.startsWith("acc:") ? await prisma.costAccount.findFirst({ where: { id: choice.slice(4), tenantId: t }, select: { id: true, costType: true } }) : null;
    const type = acc?.costType ?? (choice.startsWith("type:") ? choice.slice(5) : null);
    if (!type) return { error: "Konto bzw. Kostenart wählen" };
    const period = doc.invoiceFrom && doc.invoiceTo && doc.invoiceTo >= doc.invoiceFrom ? { serviceStart: doc.invoiceFrom, serviceEnd: doc.invoiceTo } : {};
    await prisma.$transaction(async (tx) => {
      const cost = await tx.costEntry.create({
        data: {
          tenantId: t, propertyId: doc.propertyId ?? partner.propertyId, year: date.getUTCFullYear(), type: type as never, accountId: acc?.id ?? null,
          amount, method: "AREA", umlagefaehig: fd.get("umlagefaehig") === "1", note: `Auslage: ${label}`, ...period,
        },
      });
      await tx.partnerEntry.create({ data: { tenantId: t, partnerId: partner.id, date, type: "AUSLAGE", amount, note: label, costEntryId: cost.id } });
      await tx.document.update({ where: { id: doc.id }, data: { costEntryId: cost.id, invoiceDoneAt: date } });
    });
  } else return { error: "Art der Zahlung wählen" };
  revalidatePath("/", "layout");
  return { ok: true };
}
