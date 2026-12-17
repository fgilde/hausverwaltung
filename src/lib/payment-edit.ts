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

/**
 * Zahlung löschen; ein Teilbetrag (#106) geht dabei an die ursprüngliche Buchung zurück. false = nicht gefunden.
 * Ein gelöschter Bankumsatz kommt beim nächsten Bank-Sync wieder: der Abruf beginnt dann spätestens an seinem Datum.
 */
// Banken liefern ohne neue Freigabe meist nur 90 Tage: weiter zurück würde der Abruf scheitern und der Sync hängen bleiben.
const resyncFrom = (date: Date) => new Date(Math.max(date.getTime(), Date.now() - 75 * 86_400_000));

export async function deletePayment(tenantId: string, id: string): Promise<boolean> {
  const p = await prisma.payment.findFirst({ where: { id, tenantId }, select: { id: true, amount: true, splitFromId: true, accountId: true, date: true, externalId: true } });
  if (!p) return false;
  const resync = !p.splitFromId && p.accountId && p.externalId?.startsWith("eb:");
  await prisma.$transaction([
    ...(p.splitFromId ? [prisma.payment.update({ where: { id: p.splitFromId }, data: { amount: { increment: p.amount } } })] : []),
    prisma.payment.delete({ where: { id: p.id } }),
    ...(resync
      ? [prisma.bankLink.updateMany({ where: { tenantId, accountId: p.accountId!, lastSyncAt: { gt: resyncFrom(p.date) } }, data: { lastSyncAt: resyncFrom(p.date) } })]
      : []),
  ]);
  return true;
}

export type Allocation = { chargeId: string; amount: number };

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Zuordnungen einer Buchung prüfen (#106): je Sollstellung höchstens einmal, Beträge > 0,
 * Summe nicht über dem Betrag laut Bank. null = in Ordnung, sonst Fehlertext.
 */
export function checkAllocations(allocations: Allocation[], total: number): string | null {
  const seen = new Set<string>();
  for (const a of allocations) {
    if (!a.chargeId) return "Sollstellung wählen";
    if (seen.has(a.chargeId)) return "Sollstellung doppelt gewählt";
    seen.add(a.chargeId);
    if (!Number.isFinite(a.amount) || cents(a.amount) <= 0) return "Beträge müssen größer als 0 sein";
  }
  const sum = allocations.reduce((s, a) => s + cents(a.amount), 0);
  if (cents(sum) > cents(total) + 0.001) return "Die zugeordneten Beträge übersteigen den Betrag der Buchung";
  return null;
}

type Row = { id: string; chargeId: string | null };
type Want = { chargeId: string | null; amount: number };

/**
 * Plan, welche bestehende Teilbuchung welchen Zielbetrag bekommt. Bestehende Zeilen mit gleicher
 * Sollstellung bleiben erhalten (Notizen/Belege), die Originalbuchung (rows[0]) bleibt immer.
 */
export function planAllocation(rows: Row[], wants: Want[]): { update: { id: string; want: Want }[]; create: Want[]; remove: string[] } {
  const pair = new Map<number, number>(); // want-Index → row-Index
  const usedRows = new Set<number>();
  wants.forEach((w, wi) => {
    const ri = rows.findIndex((r, i) => !usedRows.has(i) && r.chargeId === w.chargeId);
    if (ri >= 0) { pair.set(wi, ri); usedRows.add(ri); }
  });
  // Original muss bleiben: notfalls die erste Paarung an das Original umhängen
  if (!usedRows.has(0) && pair.size === wants.length && wants.length > 0) {
    const [wi, ri] = [...pair.entries()][0];
    usedRows.delete(ri);
    pair.delete(wi);
  }
  wants.forEach((_, wi) => {
    if (pair.has(wi)) return;
    const ri = rows.findIndex((_, i) => !usedRows.has(i));
    if (ri >= 0) { pair.set(wi, ri); usedRows.add(ri); }
  });
  return {
    update: [...pair.entries()].map(([wi, ri]) => ({ id: rows[ri].id, want: wants[wi] })),
    create: wants.filter((_, wi) => !pair.has(wi)),
    remove: rows.filter((_, i) => !usedRows.has(i)).map((r) => r.id),
  };
}

/**
 * Eine Bankbuchung auf mehrere Sollstellungen verteilen (#106): je Sollstellung eine (Teil-)Buchung,
 * ein nicht zugeordneter Rest (Überzahlung) bleibt als eigene Teilbuchung ohne Sollstellung.
 * Leere Liste löst alle Zuordnungen und fasst die Buchung wieder zusammen.
 * Funktioniert auch über eine Teilbuchung (wirkt dann auf die ganze ursprüngliche Buchung).
 */
export async function assignPayment(tenantId: string, id: string, allocations: Allocation[]): Promise<{ error: string } | { ids: string[] }> {
  const hit = await prisma.payment.findFirst({ where: { id, tenantId }, select: { id: true, splitFromId: true } });
  if (!hit) return { error: "Buchung nicht gefunden" };
  const root = await prisma.payment.findFirst({
    where: { id: hit.splitFromId ?? hit.id, tenantId },
    select: {
      id: true, amount: true, chargeId: true, direction: true, accountId: true, date: true,
      reference: true, counterparty: true, counterpartyIban: true,
      splits: { select: { id: true, amount: true, chargeId: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!root) return { error: "Buchung nicht gefunden" };
  if (allocations.length && root.direction !== "EINGANG") return { error: "Nur Eingänge können einer Sollstellung zugeordnet werden" };
  const total = cents(root.splits.reduce((s, p) => s + Number(p.amount), Number(root.amount)));
  const allocs = allocations.map((a) => ({ chargeId: a.chargeId, amount: cents(a.amount) }));
  const err = checkAllocations(allocs, total);
  if (err) return { error: err };
  const ids = [...new Set(allocs.map((a) => a.chargeId))];
  if (ids.length && (await prisma.charge.count({ where: { tenantId, id: { in: ids } } })) !== ids.length)
    return { error: "Sollstellung nicht gefunden" };

  const rest = cents(total - allocs.reduce((s, a) => s + a.amount, 0));
  const wants: Want[] = [...allocs, ...(rest > 0 || allocs.length === 0 ? [{ chargeId: null, amount: rest }] : [])];
  const plan = planAllocation([root, ...root.splits], wants);

  return prisma.$transaction(async (tx) => {
    if (plan.remove.length) await tx.payment.deleteMany({ where: { id: { in: plan.remove }, tenantId } });
    const out: string[] = [];
    for (const u of plan.update) {
      await tx.payment.update({ where: { id: u.id }, data: { chargeId: u.want.chargeId, amount: u.want.amount } });
      out.push(u.id);
    }
    for (const w of plan.create) {
      const part = await tx.payment.create({
        data: {
          tenantId, accountId: root.accountId, chargeId: w.chargeId, date: root.date, amount: w.amount,
          direction: root.direction, reference: root.reference, counterparty: root.counterparty,
          counterpartyIban: root.counterpartyIban, splitFromId: root.id,
        },
        select: { id: true },
      });
      out.push(part.id);
    }
    return { ids: out };
  });
}

/**
 * Wie viel einer Buchung an eine Sollstellung geht (#106): höchstens der offene Betrag,
 * der Rest bleibt als eigene Buchung ohne Sollstellung. Beträge in Euro, auf Cent gerundet.
 */
export function splitForCharge(paymentAmount: number, chargeOpen: number): { assigned: number; rest: number } {
  const assigned = cents(Math.min(paymentAmount, Math.max(0, chargeOpen)));
  return { assigned, rest: cents(paymentAmount - assigned) };
}

/**
 * Vorhandene Buchung (Bank-Sync/Import) einer Sollstellung zuordnen, aus Sicht der Sollstellung (#106).
 * Ist die Buchung größer als der offene Betrag, wird sie aufgeteilt: die Sollstellung bekommt den
 * offenen Betrag, der Rest bleibt als Teilbuchung ohne Sollstellung für weitere Zuordnungen.
 */
export async function assignToCharge(
  tenantId: string,
  paymentId: string,
  chargeId: string,
): Promise<{ error: string } | { restId?: string }> {
  const [payment, charge] = await Promise.all([
    prisma.payment.findFirst({
      where: { id: paymentId, tenantId, direction: "EINGANG" },
      select: {
        id: true, amount: true, splitFromId: true, accountId: true, date: true, direction: true,
        reference: true, counterparty: true, counterpartyIban: true,
      },
    }),
    prisma.charge.findFirst({ where: { id: chargeId, tenantId }, select: { id: true, amount: true, payments: { select: { id: true, amount: true } } } }),
  ]);
  if (!payment) return { error: "Kontobewegung nicht gefunden" };
  if (!charge) return { error: "Sollstellung nicht gefunden" };
  const open = Number(charge.amount) - charge.payments.filter((p) => p.id !== payment.id).reduce((s, p) => s + Number(p.amount), 0);
  const { assigned, rest } = splitForCharge(Number(payment.amount), open);
  if (assigned <= 0) return { error: "Die Sollstellung ist bereits vollständig bezahlt" };

  return prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: payment.id }, data: { chargeId: charge.id, amount: assigned } });
    if (rest <= 0) return {};
    const part = await tx.payment.create({
      data: {
        tenantId, accountId: payment.accountId, chargeId: null, date: payment.date, amount: rest,
        direction: payment.direction, reference: payment.reference, counterparty: payment.counterparty,
        counterpartyIban: payment.counterpartyIban, splitFromId: payment.splitFromId ?? payment.id,
      },
      select: { id: true },
    });
    return { restId: part.id };
  });
}
