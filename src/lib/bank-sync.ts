import { matchesLedgerCurrency } from "@/lib/currency";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { prisma } from "@/lib/prisma";
import { createMatchedPayment, matchBooking, openCharges, partialRules } from "@/lib/bank-booking";
import { applyExpenseRulesDetailed } from "@/server/expense-rules";
import { notifyManagers } from "@/lib/notify";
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
      // NULL ausdrücklich: manuell erfasste Zahlungen haben keine externalId und fielen bei NOT allein heraus
      OR: [{ externalId: null }, { NOT: { externalId: { startsWith: "eb:" } } }],
    },
    select: { id: true, date: true, amount: true, direction: true, counterparty: true, counterpartyIban: true, splits: { select: { amount: true } } },
  });
  const otherKey = (date: string, amount: number, direction: string) => `${date}|${amount.toFixed(2)}|${direction}`;
  type Foreign = { id: string; iban: string | null; name: string | null };
  const norm = (s: string | null | undefined) => s?.replace(/\s/g, "").toLowerCase() || null;
  const foreign = new Map<string, Foreign[]>();
  for (const p of others) {
    const k = otherKey(p.date.toISOString().slice(0, 10), p.splits.reduce((t, x) => t + Number(x.amount), Number(p.amount)), p.direction);
    foreign.set(k, [...(foreign.get(k) ?? []), { id: p.id, iban: norm(p.counterpartyIban), name: norm(p.counterparty) }]);
  }
  // Schon vorhandene Buchung zur Bankzeile: gleiche Gegenseite (IBAN, sonst Name). Ist die Gegenseite der
  // vorhandenen Buchung unbekannt, reicht Tag/Betrag/Richtung. Eine Buchung mit anderer bekannter Gegenseite
  // zählt nicht: sonst verschluckt die Zahlung von Mieter A die gleich hohe von Mieter B am selben Tag.
  const takeForeign = (m: { date: string; amount: number; direction: string; counterparty: string | null; counterpartyIban: string | null }): boolean => {
    const list = foreign.get(otherKey(m.date, m.amount, m.direction));
    if (!list?.length) return false;
    const iban = norm(m.counterpartyIban);
    const name = norm(m.counterparty);
    let i = iban ? list.findIndex((f) => f.iban === iban) : -1;
    if (i < 0 && name) i = list.findIndex((f) => !f.iban && f.name === name);
    if (i < 0) i = list.findIndex((f) => (!f.iban && !f.name) || (!iban && !name));
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  };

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
    if (!known && takeForeign({ ...m, date: m.date })) continue;
    if (known) {
      // Altimport (Bank-Referenz statt eb:-ID) steht auch in `foreign`: dort austragen, sonst verschluckt er eine andere Buchung
      for (const list of foreign.values()) {
        const i = list.findIndex((f) => f.id === known.id);
        if (i >= 0) list.splice(i, 1);
      }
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
        // Miete o. ä. automatisch erkannt: zählt als „automatisch übernommen“ (Assistent)
        ...(hits ? { autoAssigned: true } : {}),
      },
      hits,
    );
    imported++;
  }
  // wiederkehrende Ausgaben (Issue 03); ein Fehler dort darf den Abruf nicht abbrechen
  const ruleRun = await applyExpenseRulesDetailed(tenantId, startedAt).catch((e) => {
    console.error("[expense-rules]", e);
    return { applied: 0, deviations: 0 };
  });
  if (imported > 0) await notifySync(tenantId, imported, matched + ruleRun.applied - ruleRun.deviations, ruleRun.deviations);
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

/** Zusammenfassung eines Bankabrufs als Benachrichtigung: automatisch übernommen, zu prüfen, Abweichungen. */
export async function notifySync(tenantId: string, imported: number, auto: number, deviations: number) {
  const review = Math.max(0, imported - auto);
  const parts = [
    `${auto} automatisch übernommen`,
    `${review} zu prüfen`,
    ...(deviations ? [`${deviations} mit abweichendem Betrag`] : []),
  ];
  await notifyManagers(tenantId, {
    title: `Bankabruf: ${imported} neue ${imported === 1 ? "Buchung" : "Buchungen"}`,
    body: parts.join(", "),
    link: auto > 0 && review === 0 ? "/finances/review/auto" : "/finances/review",
  });
}
