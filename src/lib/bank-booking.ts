import { matchesLedgerCurrency } from "@/lib/currency";
import { getTenantCurrency } from "@/lib/tenant-currency";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseCamt053, type BankEntry } from "@/lib/adapters/bankImport";
import { applyExpenseRules } from "@/server/expense-rules";

// Bankbuchungen übernehmen (camt.053-Datei, REST/MCP, Bank-Sync):
// schon vorhandene Buchungen überspringen und Eingänge nur dann einer offenen
// Sollstellung zuordnen, wenn Betrag UND Zahler passen (#92).

type Booking = { date: string; amount: number; direction: string; reference?: string | null; ref?: string | null };

/**
 * Verwendungszweck für den Dublettenvergleich (#136): gleiche Buchung aus camt-Datei und
 * FinTS-Client trotz „Mösingen“/„Mosingen“/„Moesingen“, ß/ss, Groß-/Kleinschreibung,
 * Zeilenumbrüchen und Satzzeichen. ae/oe/ue fallen auf a/o/u, damit beide Umschriften passen.
 * ponytail: „M?singen“ (Ersatzzeichen statt Umlaut) bleibt verschieden.
 */
export const foldText = (s: string) =>
  s.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").replace(/[^a-z0-9]/g, "");

const bookingKey = (b: Booking) => [b.date, b.amount.toFixed(2), b.direction, foldText(b.reference ?? "")].join("|");

/**
 * Einträge, die noch nicht gebucht sind. Gleiche Buchungen (Tag, Betrag, Richtung,
 * Verwendungszweck) werden gezählt: stehen zwei gleiche im Auszug und eine ist schon
 * da, kommt nur die zweite dazu. So übersteht ein erneuter oder überlappender Import.
 * Mit Bankreferenz (`ref`, #136): gleiche Referenz = schon da; eine andere Referenz ist
 * eine andere Buchung, verglichen wird dann nur mit Buchungen ohne Referenz (Bank-Sync, API).
 */
export function newBookings<T extends Booking>(entries: T[], existing: Booking[]): T[] {
  const count = (list: Booking[]) => {
    const m = new Map<string, number>();
    for (const b of list) m.set(bookingKey(b), (m.get(bookingKey(b)) ?? 0) + 1);
    return m;
  };
  const known = count(existing);
  const knownNoRef = count(existing.filter((b) => !b.ref));
  const refs = new Set(existing.map((b) => b.ref).filter(Boolean));
  const seen = new Map<string, number>();
  return entries.filter((e) => {
    if (e.ref && refs.has(e.ref)) return false;
    const k = bookingKey(e);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n <= ((e.ref ? knownNoRef : known).get(k) ?? 0)) return false;
    if (e.ref) refs.add(e.ref);
    return true;
  });
}

export type Payer = { firstName: string; lastName: string; iban: string | null; accountHolder: string | null };

const norm = (s: string) =>
  s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[^a-z0-9 ]/g, "");
const ibanOf = (s: string) => s.replace(/\s/g, "").toUpperCase();

/** Passt die Gegenseite der Bankbuchung zu einem Mieter? IBAN oder Nachname/Kontoinhaber. */
export function payerMatches(p: Payer, counterparty?: string | null, counterpartyIban?: string | null): boolean {
  if (counterpartyIban && p.iban && ibanOf(counterpartyIban) === ibanOf(p.iban)) return true;
  const c = norm(counterparty ?? "");
  if (!c) return false;
  const words = (s: string) => norm(s).split(/\s+/).filter((w) => w.length >= 3);
  const has = (s: string | null) => !!s && words(s).length > 0 && words(s).every((w) => c.includes(w));
  return has(p.accountHolder) || has(p.lastName);
}

export type OpenCharge = {
  id: string;
  open: number;
  payers: Payer[];
  paymentReference?: string | null;
  /** Vertrag + Monat: Sollstellungen derselben Gruppe (z. B. Kaltmiete + NK) dürfen gemeinsam bezahlt werden */
  group?: string | null;
  /** Art der Sollstellung (MIETE, NEBENKOSTEN, …) für die Aufteilung von Teil-/Überzahlungen */
  type?: string;
};

// Führende Nullen sind beim tschechischen VS bedeutungslos („0001203“ = „1203“)
const refTokens = (s: string) =>
  s.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((t) => t.replace(/^(VS)?0+(?=\d)/, "$1"));

/** Steht die Zahlungskennung als ganzes Token im Verwendungszweck? „VS:1203“ zählt, „112034“ nicht für „1203“. */
export function referenceMatches(paymentReference?: string | null, text?: string | null): boolean {
  const want = refTokens(paymentReference ?? "");
  if (want.length === 0 || !text) return false;
  // „VS1203“ ohne Trenner: Präfix VS vor Ziffern ablösen
  const have = refTokens(text).map((t) => t.replace(/^VS(?=\d)/, "").replace(/^0+(?=\d)/, ""));
  return have.some((_, i) => want.every((w, j) => have[i + j] === w));
}

/**
 * Erste offene Sollstellung (älteste Fälligkeit) mit gleichem Betrag; wird verbraucht.
 * Zuerst nach Zahlungskennung im Verwendungszweck, sonst nach passendem Zahler.
 */
export function takeCharge(
  open: OpenCharge[],
  e: { amount: number; direction: string; reference?: string | null; counterparty?: string | null; counterpartyIban?: string | null },
): string | null {
  if (e.direction !== "EINGANG") return null;
  const exact = (o: OpenCharge) => o.open > 0 && Math.abs(o.open - e.amount) < 0.005;
  const hit =
    open.find((o) => exact(o) && referenceMatches(o.paymentReference, e.reference)) ??
    open.find((o) => exact(o) && o.payers.some((p) => payerMatches(p, e.counterparty, e.counterpartyIban)));
  if (!hit) return null;
  hit.open = 0;
  return hit.id;
}

/** id null = Rest ohne Sollstellung (Überzahlung, die nicht verteilt werden soll) */
export type ChargeHit = { id: string | null; amount: number };

/**
 * Wie takeCharge, zusätzlich Sammelzahlungen (#106): Passt keine einzelne Sollstellung, werden
 * die offenen Sollstellungen eines Vertrags und Monats (z. B. Kaltmiete + Nebenkosten getrennt)
 * zusammen genommen, wenn ihre Summe dem Betrag entspricht. Älteste Gruppe zuerst; wird verbraucht.
 */
export function takeCharges(open: OpenCharge[], e: Parameters<typeof takeCharge>[1]): ChargeHit[] | null {
  if (e.direction !== "EINGANG") return null;
  const id = takeCharge(open, e); // einzelne Sollstellung mit genau diesem Betrag hat Vorrang
  if (id) return [{ id, amount: e.amount }];
  const byRef = (o: OpenCharge) => referenceMatches(o.paymentReference, e.reference);
  const byPayer = (o: OpenCharge) => o.payers.some((p) => payerMatches(p, e.counterparty, e.counterpartyIban));
  for (const fits of [byRef, byPayer]) {
    const groups = new Map<string, OpenCharge[]>();
    for (const o of open) {
      if (!o.group || !(o.open > 0) || !fits(o)) continue;
      groups.set(o.group, [...(groups.get(o.group) ?? []), o]);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const sum = g.reduce((s, o) => s + o.open, 0);
      if (Math.abs(sum - e.amount) >= 0.005) continue;
      const hits = g.map((o) => ({ id: o.id, amount: Math.round(o.open * 100) / 100 }));
      for (const o of g) o.open = 0;
      return hits;
    }
  }
  return null;
}

export type PartialRules = {
  /** Nebenkosten vor Kaltmiete bedienen (§ 366 BGB ist strittig, daher einstellbar) */
  nkFirst: boolean;
  /** ältere offene Monate desselben Vertrags zuerst */
  arrearsFirst: boolean;
  /** Überzahlung auf die NK-Sollstellung des Monats (zählt als Vorauszahlung), sonst unzugeordnet */
  overpayToNk: boolean;
};

const PARTIAL_TYPES = ["MIETE", "NEBENKOSTEN", "SONSTIGES"];
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Teil- oder Überzahlung (Issue 02): Passt kein Betrag, aber der Zahler eindeutig zu genau einem Vertrag,
 * wird die Zahlung nach Regeln verteilt: Rückstände (älteste zuerst), dann der Monat der Zahlung
 * (Kaltmiete/NK in eingestellter Reihenfolge), Rest auf die NK-Vorauszahlung oder unzugeordnet.
 * Spätere Monate werden nicht vorab bedient. Treffer werden verbraucht.
 */
export function allocatePartial(
  open: OpenCharge[],
  e: Parameters<typeof takeCharge>[1] & { date?: string | null },
  rules: PartialRules,
): ChargeHit[] | null {
  if (e.direction !== "EINGANG" || !(e.amount > 0)) return null;
  const byRef = (o: OpenCharge) => referenceMatches(o.paymentReference, e.reference);
  const byPayer = (o: OpenCharge) => o.payers.some((p) => payerMatches(p, e.counterparty, e.counterpartyIban));
  for (const fits of [byRef, byPayer]) {
    const cands = open.filter((o) => o.open > 0.005 && o.group && PARTIAL_TYPES.includes(o.type ?? "MIETE") && fits(o));
    if (!cands.length) continue;
    const leases = new Set(cands.map((o) => o.group!.split(":")[0]));
    if (leases.size !== 1) return null; // Zahler passt zu mehreren Verträgen: nicht raten
    const month = (e.date ?? new Date().toISOString()).slice(0, 7);
    const monthOf = (o: OpenCharge) => o.group!.split(":")[1];
    const months = [...new Set(cands.map(monthOf))].sort();
    const current = [...months].reverse().find((m) => m <= month) ?? months[0];
    const rank = (o: OpenCharge) => ((o.type === "NEBENKOSTEN") !== rules.nkFirst ? 1 : 0);
    const byOrder = (a: OpenCharge, b: OpenCharge) => monthOf(a).localeCompare(monthOf(b)) || rank(a) - rank(b);
    const seq = cands
      .filter((o) => monthOf(o) === current || (rules.arrearsFirst && monthOf(o) < current))
      .sort(byOrder);
    let rest = r2(e.amount);
    const hits: ChargeHit[] = [];
    for (const o of seq) {
      if (rest <= 0.005) break;
      const take = r2(Math.min(o.open, rest));
      hits.push({ id: o.id, amount: take });
      o.open = r2(o.open - take);
      rest = r2(rest - take);
    }
    if (rest > 0.005) {
      // Miete vor der Sollstellung des Monats: nicht als Überzahlung auf einen alten Monat buchen, bleibt unzugeordnet
      if (current !== month) {
        // verbrauchte Beträge zurückgeben, sonst fehlen sie der nächsten Buchung desselben Laufs
        for (const h of hits) { const o = seq.find((s) => s.id === h.id); if (o) o.open = r2(o.open + h.amount); }
        return null;
      }
      const cur = cands.filter((o) => monthOf(o) === current);
      const target = rules.overpayToNk ? (cur.find((o) => o.type === "NEBENKOSTEN") ?? cur.find((o) => o.type === "MIETE")) : undefined;
      const hit = target && hits.find((h) => h.id === target.id);
      if (hit) hit.amount = r2(hit.amount + rest);
      else hits.push({ id: target?.id ?? null, amount: rest });
      if (target) target.open = r2(target.open - rest);
    }
    return hits;
  }
  return null;
}

/**
 * Bankbuchung anlegen und den Treffern zuordnen: erste Sollstellung an der Buchung selbst,
 * weitere als Teilbuchungen (#106). Summe der Teile = Betrag laut Bank.
 */
export async function createMatchedPayment(
  data: Omit<Prisma.PaymentUncheckedCreateInput, "chargeId" | "splitFromId">,
  hits: ChargeHit[] | null,
): Promise<void> {
  if (!hits || hits.length < 2) {
    await prisma.payment.create({ data: { ...data, chargeId: hits?.[0]?.id ?? null } });
    return;
  }
  const total = Number(data.amount);
  const rest = hits.slice(1);
  const first = Math.round((total - rest.reduce((s, h) => s + h.amount, 0)) * 100) / 100;
  await prisma.$transaction(async (tx) => {
    const p = await tx.payment.create({ data: { ...data, chargeId: hits[0].id, amount: first }, select: { id: true } });
    for (const h of rest) {
      await tx.payment.create({
        data: {
          tenantId: data.tenantId, accountId: data.accountId, date: data.date, direction: data.direction,
          reference: data.reference, counterparty: data.counterparty, counterpartyIban: data.counterpartyIban,
          chargeId: h.id, amount: h.amount, splitFromId: p.id,
        },
      });
    }
  });
}

/** Vertrag + Abrechnungsmonat einer Sollstellung, z. B. Kaltmiete und NK getrennt; ohne Vertrag keine Gruppe. */
export function chargeGroup(leaseId: string | null | undefined, period: Date): string | null {
  return leaseId ? `${leaseId}:${period.toISOString().slice(0, 7)}` : null;
}

const payerSelect = { select: { firstName: true, lastName: true, iban: true, accountHolder: true } } as const;

export async function openCharges(tenantId: string): Promise<OpenCharge[]> {
  const charges = await prisma.charge.findMany({
    where: { tenantId },
    orderBy: { dueDate: "asc" },
    include: {
      payments: { select: { amount: true } },
      lease: { select: { paymentReference: true, renters: { select: { person: payerSelect } } } },
      areaAllocation: { select: { leaseId: true, person: payerSelect, lease: { select: { paymentReference: true, renters: { select: { person: payerSelect } } } } } },
    },
  });
  return charges
    .map((c) => ({
      id: c.id,
      open: Number(c.amount) - c.payments.reduce((a, p) => a + Number(p.amount), 0),
      payers: [
        ...(c.lease?.renters.map((r) => r.person) ?? []),
        ...(c.areaAllocation?.person ? [c.areaAllocation.person] : []),
        ...(c.areaAllocation?.lease?.renters.map((r) => r.person) ?? []),
      ],
      paymentReference: c.lease?.paymentReference ?? c.areaAllocation?.lease?.paymentReference ?? null,
      // Sammelzahlung (#167): Sollstellungen desselben Vertrags und Monats
      group: chargeGroup(c.leaseId ?? c.areaAllocation?.leaseId, c.period),
      type: c.type,
    }))
    .filter((c) => c.open > 0);
}

/** Regeln für Teil-/Überzahlungen des Mandanten; null = ausgeschaltet. */
export async function partialRules(tenantId: string): Promise<PartialRules | null> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { partialAuto: true, partialNkFirst: true, partialArrearsFirst: true, partialOverpayToNk: true },
  });
  return t?.partialAuto ? { nkFirst: t.partialNkFirst, arrearsFirst: t.partialArrearsFirst, overpayToNk: t.partialOverpayToNk } : null;
}

/** Zuordnung einer Bankbuchung: genauer Betrag bzw. Sammelzahlung, sonst (wenn eingeschaltet) Teil-/Überzahlung. */
export function matchBooking(open: OpenCharge[], e: Parameters<typeof allocatePartial>[1], rules: PartialRules | null): { hits: ChargeHit[] | null; note?: string } {
  const hits = takeCharges(open, e);
  if (hits || !rules) return { hits };
  const partial = allocatePartial(open, e, rules);
  return partial ? { hits: partial, note: PARTIAL_NOTE } : { hits: null };
}
export const PARTIAL_NOTE = "Automatisch aufgeteilt (Teil-/Überzahlung)";

/** camt.053-Auszug buchen. Fehler kommen als { error } mit Text für die Oberfläche. */
export async function importCamtStatement(
  tenantId: string,
  accountId: string | null,
  xml: string,
): Promise<{ error: string } | { imported: number; skipped: number; matched: number }> {
  if (accountId && !(await prisma.account.findFirst({ where: { id: accountId, tenantId }, select: { id: true } })))
    return { error: "Konto nicht gefunden" };
  let entries: BankEntry[];
  try {
    entries = parseCamt053(xml);
  } catch {
    return { error: "camt.053 konnte nicht gelesen werden" };
  }
  if (entries.length === 0) return { error: "Keine Buchungen in der Datei" };

  const currency = await getTenantCurrency(tenantId);
  const foreign = [...new Set(entries.filter((e) => !matchesLedgerCurrency(e.currency, currency)).map((e) => e.currency ?? "ohne Angabe"))];
  if (foreign.length) {
    return { error: `Der Kontoauszug enthält Buchungen in ${foreign.join(", ")}; die Buchhaltung führt ${currency}. Nichts importiert.` };
  }

  const existing = await prisma.payment.findMany({
    // aufgeteilte Buchungen (#106) zählen mit ihren Teilbeträgen als eine
    where: { tenantId, accountId, splitFromId: null, date: { in: [...new Set(entries.map((e) => e.date))].map((d) => new Date(d)) } },
    select: { date: true, amount: true, direction: true, reference: true, externalId: true, splits: { select: { amount: true } } },
  });
  // Bankreferenz je Konto als externalId (#136); externalId ist je Mandant eindeutig
  const refId = (ref: string) => `camt:${accountId ?? ""}:${ref}`;
  const fresh = newBookings(
    entries.map((e) => ({ ...e, ref: e.bankRef ? refId(e.bankRef) : null })),
    existing.map((p) => ({
      date: p.date.toISOString().slice(0, 10), amount: p.splits.reduce((s, x) => s + Number(x.amount), Number(p.amount)), direction: p.direction, reference: p.reference,
      ref: p.externalId?.startsWith("camt:") ? p.externalId : null,
    })),
  );

  const [open, rules] = await Promise.all([openCharges(tenantId), partialRules(tenantId)]);
  const startedAt = new Date();
  let matched = 0;
  // ponytail: kein Lock; zwei gleichzeitige Importe derselben Datei können doppeln.
  for (const e of fresh) {
    const { hits, note } = matchBooking(open, e, rules);
    if (hits) matched++;
    await createMatchedPayment(
      {
        tenantId, accountId, date: new Date(e.date), amount: e.amount, direction: e.direction,
        reference: e.reference, counterparty: e.counterparty, counterpartyIban: e.counterpartyIban, externalId: e.ref,
        ...(note ? { note } : {}),
        ...(hits ? { autoAssigned: true } : {}),
      },
      hits,
    );
  }
  // Wiederkehrende Ausgaben (Issue 03): neue Ausgänge an Regeln erkennen
  // Fehler hier darf den Import nicht als fehlgeschlagen melden: die Buchungen sind schon angelegt
  await applyExpenseRules(tenantId, startedAt).catch((e) => console.error("[expense-rules]", e));
  return { imported: fresh.length, skipped: entries.length - fresh.length, matched };
}
