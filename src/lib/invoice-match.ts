import { prisma } from "@/lib/prisma";

// Rechnung ↔ Umsatz: eine Rechnung passt zu einer Abbuchung, wenn die Rechnungsnummer
// (oder der Verwendungszweck laut Rechnung) im Verwendungszweck steht, oder wenn Betrag,
// Zeitraum und Empfänger (IBAN oder Name) passen.

const DAY = 86_400_000;
export const INVOICE_SELECT = {
  id: true, name: true, propertyId: true, createdAt: true, invoiceNo: true, invoiceDue: true, invoiceSeller: true, invoiceIban: true,
  invoiceRef: true, invoiceDate: true, invoiceDueDate: true, invoiceFrom: true, invoiceTo: true, invoiceDebit: true,
} as const;

export type InvoiceDoc = {
  id: string; name: string; propertyId: string | null; createdAt: Date; invoiceNo: string | null; invoiceDue: unknown; invoiceSeller: string | null;
  invoiceIban: string | null; invoiceRef: string | null; invoiceDate: Date | null; invoiceDueDate: Date | null; invoiceFrom: Date | null; invoiceTo: Date | null;
};
export type PaymentLike = { amount: unknown; date: Date; reference: string | null; counterparty: string | null; counterpartyIban: string | null; direction: string };
export type InvoiceWhy = "ref" | "amount";

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const iban = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "").toUpperCase();
/** Wörter des Rechnungsstellers, die im Namen der Gegenseite vorkommen sollten (ohne Rechtsform). */
const nameWords = (s: string | null) =>
  (s ?? "").toLowerCase().split(/[^a-zäöüß0-9]+/).filter((w) => w.length >= 4 && !["gmbh", "mbh", "gbr", "kgaa", "stadt", "werke"].includes(w));

/** Passt die Rechnung zum Umsatz? Liefert den Grund, sonst null. */
export function invoiceFits(doc: InvoiceDoc, p: PaymentLike): InvoiceWhy | null {
  if (p.direction !== "AUSGANG" || doc.invoiceDue == null) return null;
  const ref = norm(p.reference);
  const refHit = [doc.invoiceNo, doc.invoiceRef].some((x) => norm(x).length >= 4 && ref.includes(norm(x)));
  const amountHit = Math.abs(Number(p.amount) - Number(doc.invoiceDue)) < 0.005;
  const base = (doc.invoiceDate ?? doc.createdAt).getTime();
  const until = Math.max(base, doc.invoiceDueDate?.getTime() ?? 0) + 75 * DAY;
  const inWindow = p.date.getTime() >= base - 15 * DAY && p.date.getTime() <= until;
  if (refHit && (amountHit || inWindow)) return "ref";
  const ibanHit = !!doc.invoiceIban && iban(doc.invoiceIban) === iban(p.counterpartyIban);
  // andere IBAN als auf der Rechnung: nicht über den Namen zuordnen
  const ibanOther = !!doc.invoiceIban && !!p.counterpartyIban && !ibanHit;
  const cp = (p.counterparty ?? "").toLowerCase();
  const nameHit = !ibanOther && nameWords(doc.invoiceSeller).some((w) => cp.includes(w));
  return amountHit && inWindow && (ibanHit || nameHit) ? "amount" : null;
}

/** Reihenfolge der Treffer: Nummer, dann gleiche IBAN, dann zeitlich am nächsten an Fälligkeit bzw. Rechnungsdatum. */
function rank(doc: InvoiceDoc, p: PaymentLike, why: InvoiceWhy) {
  const target = (doc.invoiceDueDate ?? doc.invoiceDate ?? doc.createdAt).getTime();
  const ibanHit = !!doc.invoiceIban && iban(doc.invoiceIban) === iban(p.counterpartyIban);
  return (why === "ref" ? 0 : ibanHit ? 1 : 2) * 1e13 + Math.abs(p.date.getTime() - target);
}

/** Offene Rechnungen (noch an keinem Umsatz), die zu diesem Umsatz passen; Treffer über die Nummer zuerst. */
export async function invoicesForPayment(tenantId: string, p: PaymentLike & { id: string }) {
  if (p.direction !== "AUSGANG") return [];
  const docs = await prisma.document.findMany({
    // offen oder schon an genau diesem Umsatz (von Hand bezahlt, noch zu buchen)
    where: { tenantId, invoiceDue: { not: null }, invoiceDoneAt: null, OR: [{ payments: { none: {} } }, { payments: { some: { id: p.id } } }] },
    select: INVOICE_SELECT, orderBy: { createdAt: "desc" }, take: 500,
  });
  return docs
    .map((d) => ({ d, why: invoiceFits(d, p) }))
    .filter((x): x is { d: (typeof docs)[number]; why: InvoiceWhy } => x.why != null)
    .sort((a, b) => rank(a.d, p, a.why) - rank(b.d, p, b.why));
}

/** Umsätze, zu denen eine Rechnung passt (für die Übersicht und das Markieren gebuchter Umsätze). */
export async function paymentsForInvoice(tenantId: string, doc: InvoiceDoc) {
  if (doc.invoiceDue == null) return [];
  const base = doc.invoiceDate ?? doc.createdAt;
  const due = Number(doc.invoiceDue);
  const no = doc.invoiceNo?.trim();
  const rows = await prisma.payment.findMany({
    where: {
      tenantId, direction: "AUSGANG", splitFromId: null, documents: { none: { id: doc.id } },
      date: { gte: new Date(base.getTime() - 15 * DAY), lte: new Date(Math.max(base.getTime(), doc.invoiceDueDate?.getTime() ?? 0) + 75 * DAY) },
      OR: [{ amount: { gte: due - 0.005, lte: due + 0.005 } }, ...(no && no.length >= 4 ? [{ reference: { contains: no, mode: "insensitive" as const } }] : [])],
    },
    select: { id: true, amount: true, date: true, reference: true, counterparty: true, counterpartyIban: true, direction: true, reviewedAt: true, flaggedAt: true },
    orderBy: { date: "asc" },
  });
  return rows
    .map((p) => ({ p, why: invoiceFits(doc, p) }))
    .filter((x): x is { p: (typeof rows)[number]; why: InvoiceWhy } => x.why != null)
    .sort((a, b) => rank(doc, a.p, a.why) - rank(doc, b.p, b.why));
}

/** Neue Rechnung zu einem schon gebuchten Umsatz: den Umsatz „Zur Prüfung“ legen, damit der Beleg angehängt wird. */
export async function flagBookedMatch(tenantId: string, documentId: string) {
  const doc = await prisma.document.findFirst({ where: { id: documentId, tenantId }, select: INVOICE_SELECT });
  if (!doc) return;
  const [hit] = await paymentsForInvoice(tenantId, doc);
  if (!hit || !hit.p.reviewedAt || hit.p.flaggedAt) return;
  await prisma.payment.update({
    where: { id: hit.p.id },
    data: { flaggedAt: new Date(), flagNote: `Rechnung ${doc.invoiceNo ?? doc.name} passt – als Beleg anhängen?` },
  });
}

/**
 * Rechnung als Beleg an einen Umsatz hängen, samt der übrigen Anhänge derselben Mail (z. B. PDF zur XRechnung).
 * Hat der Umsatz eine Kostenposition, hängt der Beleg auch dort; mit `period` übernimmt eine eigene
 * Kostenposition ohne Leistungszeitraum den Zeitraum der Rechnung.
 */
export async function linkInvoice(tenantId: string, paymentId: string, documentId: string, period = false): Promise<boolean> {
  const doc = await prisma.document.findFirst({
    where: { id: documentId, tenantId },
    select: { id: true, invoiceFrom: true, invoiceTo: true, inboundAttachments: { select: { inboundEmailId: true } } },
  });
  if (!doc || !(await prisma.payment.count({ where: { id: paymentId, tenantId } }))) return false;
  const mails = doc.inboundAttachments.map((a) => a.inboundEmailId);
  const siblings = mails.length
    ? await prisma.inboundEmailAttachment.findMany({ where: { inboundEmailId: { in: mails }, documentId: { not: null } }, select: { documentId: true } })
    : [];
  const ids = [...new Set([doc.id, ...siblings.map((s) => s.documentId!)])];
  await prisma.payment.update({ where: { id: paymentId }, data: { documents: { connect: ids.map((id) => ({ id })) } } });
  const entries = await prisma.costEntry.findMany({
    where: { tenantId, OR: [{ paymentId }, { bookings: { some: { paymentId } } }] },
    select: { id: true, paymentId: true, serviceStart: true }, orderBy: { createdAt: "asc" },
  });
  if (entries.length) await prisma.document.updateMany({ where: { id: { in: ids }, costEntryId: null }, data: { costEntryId: entries[0].id } });
  if (period && doc.invoiceFrom && doc.invoiceTo && doc.invoiceTo >= doc.invoiceFrom)
    await prisma.costEntry.updateMany({
      where: { id: { in: entries.filter((e) => e.paymentId === paymentId && !e.serviceStart).map((e) => e.id) } },
      data: { serviceStart: doc.invoiceFrom, serviceEnd: doc.invoiceTo },
    });
  return true;
}

/** Kontobewegungen zur Auswahl beim Verbinden: passende zuerst, dann Abbuchungen gleichen Betrags im weiteren Zeitraum. */
export async function paymentChoices(tenantId: string, doc: InvoiceDoc) {
  if (doc.invoiceDue == null) return [];
  const hits = await paymentsForInvoice(tenantId, doc);
  const base = (doc.invoiceDate ?? doc.createdAt).getTime();
  const due = Number(doc.invoiceDue);
  const more = await prisma.payment.findMany({
    where: {
      tenantId, direction: "AUSGANG", splitFromId: null, documents: { none: { id: doc.id } },
      id: { notIn: hits.map((h) => h.p.id) }, amount: { gte: due - 0.005, lte: due + 0.005 },
      date: { gte: new Date(base - 60 * DAY), lte: new Date(Math.max(base, doc.invoiceDueDate?.getTime() ?? 0) + 180 * DAY) },
    },
    select: { id: true, amount: true, date: true, reference: true, counterparty: true },
    orderBy: { date: "asc" }, take: 10,
  });
  return [...hits.map((h) => ({ ...h.p, fits: true })), ...more.map((p) => ({ ...p, fits: false }))];
}
