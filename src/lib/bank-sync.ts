import { matchesLedgerCurrency } from "@/lib/currency";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { prisma } from "@/lib/prisma";
import { createMatchedPayment, matchBooking, openCharges, partialRules } from "@/lib/bank-booking";
import { applyExpenseRules } from "@/server/expense-rules";
import { decryptSecret } from "@/lib/crypto";
import * as eb from "@/lib/adapters/enablebanking";

// Bank-Sync ohne Auth-Bezug: genutzt von „Konten synchronisieren“ (manuell) und
// vom täglichen Hintergrund-Job (#54).

export type BankSyncResult = { imported: number; matched: number; skippedCurrency: number; failed: string[] };

export async function bankConnector(tenantId: string): Promise<eb.Connector | null> {
  const c = await prisma.bankConnector.findUnique({ where: { tenantId } });
  if (!c) return null;
  return { applicationId: c.applicationId, privateKeyPem: decryptSecret(c.privateKeyEnc), baseUrl: c.baseUrl ?? undefined };
}

/** Transaktionen einer Verknüpfung abrufen, als Zahlungen buchen, offene Posten zuordnen. */
export async function syncLink(tenantId: string, linkId: string, conn: eb.Connector) {
  const link = await prisma.bankLink.findFirst({ where: { id: linkId, tenantId } });
  if (!link) throw new Error("Verknüpfung nicht gefunden");
  // 14 Tage Überlappung: Banken buchen teils rückdatiert (Buchungsdatum vor dem letzten Sync, #73).
  const from = link.lastSyncAt ? new Date(link.lastSyncAt.getTime() - 14 * 86_400_000) : new Date(Date.now() - 90 * 86_400_000);
  const currency = await getTenantCurrency(tenantId);
  const raw = await eb.getTransactions(conn, link.accountUid, from.toISOString().slice(0, 10));

  // Offene Sollstellungen für Auto-Zuordnung (wie camt.053-Import: Betrag und Zahler müssen passen).
  const [open, rules] = await Promise.all([openCharges(tenantId), partialRules(tenantId)]);
  const startedAt = new Date();

  // Buchungen, die auf anderem Weg ins Konto kamen (camt-Datei, Altimport, manuell), tragen keine
  // Enable-Banking-ID: gleiche Tag/Betrag/Richtung zählen als schon da (Verwendungszweck ist je Quelle
  // anders formatiert). Gezählt, damit zwei gleiche Buchungen eines Tages beide ankommen, wenn nur eine da ist.
  const rows = raw.map((r) => eb.mapTransaction(r));
  const dates = [...new Set(rows.map((m) => m.date).filter((d): d is string => !!d))];
  const others = await prisma.payment.findMany({
    where: {
      tenantId, accountId: link.accountId, splitFromId: null,
      date: { in: dates.map((d) => new Date(d)) },
      NOT: { externalId: { startsWith: "eb:" } },
    },
    select: { date: true, amount: true, direction: true, splits: { select: { amount: true } } },
  });
  const otherKey = (date: string, amount: number, direction: string) => `${date}|${amount.toFixed(2)}|${direction}`;
  const foreign = new Map<string, number>();
  for (const p of others) {
    const k = otherKey(p.date.toISOString().slice(0, 10), p.splits.reduce((t, x) => t + Number(x.amount), Number(p.amount)), p.direction);
    foreign.set(k, (foreign.get(k) ?? 0) + 1);
  }

  let imported = 0;
  let matched = 0;
  let skippedCurrency = 0;
  for (const m of rows) {
    if (!m.externalId || !m.date || m.amount <= 0) continue;
    if (!matchesLedgerCurrency(m.currency, currency)) {
      skippedCurrency++;
      continue;
    }
    // Dedup: bereits importierte externe Transaktion überspringen (Gegenseite ggf. nachtragen, #60).
    // Vor #73 importierte Zahlungen tragen nur die Bank-Referenz → zusätzlich über Datum+Betrag abgleichen.
    const known = await prisma.payment.findFirst({
      where: {
        tenantId,
        accountId: link.accountId,
        OR: [
          { externalId: m.externalId },
          // aufgeteilte Buchung (#106): Betrag steht nicht mehr komplett im Original
          ...(m.legacyId ? [{ externalId: m.legacyId, date: new Date(m.date), OR: [{ amount: m.amount }, { splits: { some: {} } }] }] : []),
        ],
      },
      select: { id: true, counterparty: true },
    });
    if (!known) {
      const k = otherKey(m.date, m.amount, m.direction);
      const n = foreign.get(k) ?? 0;
      if (n > 0) {
        foreign.set(k, n - 1);
        continue;
      }
    }
    if (known) {
      if (!known.counterparty && m.counterparty) {
        await prisma.payment.update({ where: { id: known.id }, data: { counterparty: m.counterparty, counterpartyIban: m.counterpartyIban } });
      }
      continue;
    }
    // Sammelzahlung (z. B. Kaltmiete + NK getrennt) wird auf die Sollstellungen aufgeteilt (#106)
    // Teil-/Überzahlung nach den Regeln des Mandanten (Issue 02), wenn kein Betrag passt
    const { hits, note } = matchBooking(open, m, rules);
    if (hits) matched++;
    await createMatchedPayment(
      {
        tenantId, accountId: link.accountId, date: new Date(m.date), amount: m.amount,
        direction: m.direction, reference: m.reference, externalId: m.externalId,
        counterparty: m.counterparty, counterpartyIban: m.counterpartyIban,
        ...(note ? { note } : {}),
      },
      hits,
    );
    imported++;
  }
  await applyExpenseRules(tenantId, startedAt); // wiederkehrende Ausgaben (Issue 03)
  await prisma.bankLink.update({ where: { id: link.id }, data: { lastSyncAt: new Date() } });
  // Kontostand laut Bank (#57); manche Banken liefern keine Salden, dann bleibt der alte Wert.
  try {
    const bal = eb.pickBalance(await eb.getBalances(conn, link.accountUid));
    if (bal && matchesLedgerCurrency(bal.currency, currency)) {
      await prisma.account.update({
        where: { id: link.accountId },
        data: { balance: bal.amount, balanceAt: bal.date ? new Date(bal.date) : new Date() },
      });
    }
  } catch (e) {
    console.warn(`[bank] Kontostand ${link.id}: ${e instanceof Error ? e.message : e}`);
  }
  return { imported, matched, skippedCurrency };
}

/** Alle verbundenen Konten eines Mandanten synchronisieren; Fehler je Konto sammeln. */
export async function syncTenantBank(tenantId: string): Promise<BankSyncResult | { error: string }> {
  let conn: eb.Connector | null;
  try {
    conn = await bankConnector(tenantId);
  } catch {
    return { error: "Bank-Connector-Schlüssel ungültig, bitte in den Einstellungen neu hinterlegen" };
  }
  if (!conn) return { error: "Kein Bank-Connector konfiguriert" };
  const links = await prisma.bankLink.findMany({ where: { tenantId }, include: { account: { select: { name: true } } } });
  const res: BankSyncResult = { imported: 0, matched: 0, skippedCurrency: 0, failed: [] };
  for (const l of links) {
    if (l.consentValidUntil && l.consentValidUntil < new Date()) {
      res.failed.push(`${l.account.name}: Freigabe abgelaufen`);
      continue;
    }
    try {
      const r = await syncLink(tenantId, l.id, conn);
      res.imported += r.imported;
      res.matched += r.matched;
      res.skippedCurrency += r.skippedCurrency;
    } catch (e) {
      res.failed.push(`${l.account.name}: ${e instanceof Error ? e.message : "Abruf fehlgeschlagen"}`);
    }
  }
  return res;
}
