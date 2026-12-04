import { prisma } from "@/lib/prisma";

export type PaymentEdit = {
  /** null löst die Zuordnung; undefined = unverändert */
  chargeId?: string | null;
  note?: string | null;
  documentIds?: string[];
  /** Überzahlung: Teilbetrag als eigene Buchung einer weiteren Sollstellung (#106) */
  split?: { amount: number; chargeId: string };
};

/**
 * Kontobewegung ändern, geteilt von Oberfläche und REST/MCP (#23, #106, #131): Zuordnung zur
 * Sollstellung setzen oder lösen, Notiz, Belege, Teilbetrag abspalten. Betrag, Datum, Richtung
 * und Konto bleiben wie von der Bank geliefert. Fehler als Text für Dialog bzw. API.
 */
export async function editPayment(tenantId: string, id: string, e: PaymentEdit): Promise<{ error: string } | { splitId?: string }> {
  const payment = await prisma.payment.findFirst({
    where: { id, tenantId },
    select: { id: true, direction: true, amount: true, splitFromId: true },
  });
  if (!payment) return { error: "Buchung nicht gefunden" };
  const chargeExists = async (chargeId: string) =>
    !!(await prisma.charge.findFirst({ where: { id: chargeId, tenantId }, select: { id: true } }));
  if (e.chargeId) {
    if (payment.direction !== "EINGANG") return { error: "Nur Eingänge können einer Sollstellung zugeordnet werden" };
    if (!(await chargeExists(e.chargeId))) return { error: "Sollstellung nicht gefunden" };
  }
  if (e.documentIds?.length) {
    const cnt = await prisma.document.count({ where: { tenantId, id: { in: e.documentIds } } });
    if (cnt !== e.documentIds.length) return { error: "Dokument nicht gefunden" };
  }
  const split = e.split;
  if (split) {
    if (payment.direction !== "EINGANG") return { error: "Nur Eingänge lassen sich aufteilen" };
    if (!split.chargeId) return { error: "Sollstellung für den Teilbetrag wählen" };
    if (!(split.amount > 0) || split.amount >= Number(payment.amount)) return { error: "Teilbetrag muss kleiner als der Betrag der Buchung sein" };
    if (!(await chargeExists(split.chargeId))) return { error: "Sollstellung nicht gefunden" };
  }

  return prisma.$transaction(async (tx) => {
    const p = await tx.payment.update({
      where: { id: payment.id },
      data: {
        ...(e.note !== undefined ? { note: e.note } : {}),
        ...(e.chargeId !== undefined ? { chargeId: e.chargeId } : {}),
        ...(e.documentIds !== undefined ? { documents: { set: e.documentIds.map((docId) => ({ id: docId })) } } : {}),
        ...(split ? { amount: { decrement: split.amount } } : {}),
      },
    });
    if (!split) return {};
    const part = await tx.payment.create({
      data: {
        tenantId, accountId: p.accountId, chargeId: split.chargeId, date: p.date, amount: split.amount,
        direction: p.direction, reference: p.reference, counterparty: p.counterparty, counterpartyIban: p.counterpartyIban,
        splitFromId: payment.splitFromId ?? payment.id,
      },
      select: { id: true },
    });
    return { splitId: part.id };
  });
}

/** Zahlung löschen; ein Teilbetrag (#106) geht dabei an die ursprüngliche Buchung zurück. false = nicht gefunden. */
export async function deletePayment(tenantId: string, id: string): Promise<boolean> {
  const p = await prisma.payment.findFirst({ where: { id, tenantId }, select: { id: true, amount: true, splitFromId: true } });
  if (!p) return false;
  await prisma.$transaction([
    ...(p.splitFromId ? [prisma.payment.update({ where: { id: p.splitFromId }, data: { amount: { increment: p.amount } } })] : []),
    prisma.payment.delete({ where: { id: p.id } }),
  ]);
  return true;
}
