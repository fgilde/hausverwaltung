import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { monthCharges } from "@/lib/rent-components";
import { bankTerms, matchesTerms } from "@/lib/contractor";
import { ibanKey, paymentState, suggestLease, suggestPast, type LeaseWhy, type Past, type SuggestLease } from "@/lib/payment-suggest";
import type { RentRow } from "@/lib/rent-allocate";
import { mergeParts, ruleNumber, splitFits } from "@/lib/cost-split";
import { accountChoice, accountLabel } from "@/lib/cost-account";
import { findRule } from "@/lib/expense-rules";
import { loadCostTypes } from "@/server/cost-types";

// Umsatz-Assistent: Bankumsätze als Liste mit Status und Vorschlag, dazu die Auswahllisten für einen Umsatz.

export const REVIEW_VIEWS = ["open", "auto", "flagged", "skipped", "done"] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];

/** Automatisch übernommen und ohne Abweichung: nur noch zu bestätigen. */
const AUTO_OK = { autoAssigned: true, expectedAmount: null };

/** Filter je Ansicht; „open“ ist auch die Zahl auf dem Dashboard. */
export function reviewWhere(tenantId: string, view: ReviewView): Prisma.PaymentWhereInput {
  const base = { tenantId, splitFromId: null };
  if (view === "flagged") return { ...base, flaggedAt: { not: null } };
  if (view === "done") return { ...base, reviewedAt: { not: null } };
  if (view === "skipped") return { ...base, reviewedAt: null, flaggedAt: null, skippedAt: { not: null } };
  if (view === "auto") return { ...base, reviewedAt: null, skippedAt: null, flaggedAt: null, ...AUTO_OK };
  return { ...base, reviewedAt: null, skippedAt: null, flaggedAt: null, NOT: AUTO_OK };
}

const PERSON = { select: { firstName: true, lastName: true, iban: true, accountHolder: true } } as const;
const CHARGE = {
  select: {
    type: true, period: true, leaseId: true,
    lease: { select: { unit: { select: { label: true } }, renters: { select: { person: { select: { firstName: true, lastName: true } } } } } },
  },
} as const;
const ENTRY = {
  select: {
    id: true, type: true, propertyId: true, buildingId: true, accountId: true, method: true, amount: true, account: { select: { number: true, name: true } },
    property: { select: { name: true } }, unitShares: { select: { unitId: true, unit: { select: { label: true } } } },
  },
} as const;
const INCLUDE = {
  account: { select: { id: true, name: true } },
  charge: CHARGE,
  splits: { select: { amount: true, charge: CHARGE } },
  costEntry: ENTRY,
  measureCosts: { select: { amount: true, measureId: true, measure: { select: { title: true, unitId: true, propertyId: true, buildingId: true } } } },
  partnerEntry: { select: { type: true, partnerId: true, partner: { select: { person: { select: { firstName: true, lastName: true } } } } } },
  expenseRule: { select: { id: true, name: true } },
  transferAccount: { select: { id: true, name: true } },
  contract: { select: { id: true, name: true } },
  costBookings: { select: { amount: true, costEntry: ENTRY }, orderBy: [{ amount: "desc" }, { id: "asc" }] },
} satisfies Prisma.PaymentInclude;

type Row = Prisma.PaymentGetPayload<{ include: typeof INCLUDE }>;
const name = (x: { firstName: string | null; lastName: string }) => [x.firstName, x.lastName].filter(Boolean).join(" ");
const cents = (n: number) => Math.round(n * 100) / 100;

/** Betrag laut Bank: Buchung samt abgespaltener Teilbeträge. */
export const bankAmount = (p: { amount: unknown; splits: { amount: unknown }[] }) => cents(p.splits.reduce((s, x) => s + Number(x.amount), Number(p.amount)));

/** Ein Teil der Kosten einer Buchung; Betrag immer in Richtung der Buchung (Gutschrift positiv). */
export type CostPart = { propertyId: string; property: string; buildingId: string; unitId: string; unit: string; account: string; label: string; costType: string | null; amount: number };
export type Target =
  | { kind: "cost"; parts: CostPart[] }
  | { kind: "transfer"; accountId: string; label: string }
  | { kind: "partner"; partnerId: string; type: string; label: string };

/** Alle Kosten einer Buchung: eigene Kostenposition und Einzelbuchungen, gleiche Ziele zusammengefasst. */
export function costPartsOf(p: Pick<Row, "costEntry" | "costBookings" | "direction">): CostPart[] {
  const sign = p.direction === "EINGANG" ? -1 : 1;
  const rows = [
    ...(p.costEntry ? [{ c: p.costEntry, amount: p.costEntry.amount }] : []),
    ...p.costBookings.filter((b) => b.costEntry.id !== p.costEntry?.id).map((b) => ({ c: b.costEntry, amount: b.amount })),
  ];
  return mergeParts(
    rows.map(({ c, amount }) => {
      const unit = c.method === "CUSTOM" && c.unitShares.length === 1 ? c.unitShares[0] : null;
      return {
        propertyId: c.propertyId, property: c.property.name, buildingId: unit ? "" : (c.buildingId ?? ""), unitId: unit?.unitId ?? "", unit: unit?.unit.label ?? "",
        account: accountChoice(c), label: c.account ? accountLabel(c.account) : "", costType: c.account ? null : c.type, amount: cents(Number(amount) * sign),
      };
    }),
    (x) => `${x.account}|${x.propertyId}|${x.buildingId}|${x.unitId}`,
  );
}

/** Zuordnung eines Umsatzes als Vorlage für gleiche Umsätze. */
function targetOf(p: Pick<Row, "costEntry" | "costBookings" | "direction" | "transferAccount" | "partnerEntry">): Target | null {
  const parts = costPartsOf(p);
  if (parts.length) return { kind: "cost", parts };
  if (p.transferAccount) return { kind: "transfer", accountId: p.transferAccount.id, label: p.transferAccount.name };
  if (p.partnerEntry) return { kind: "partner", partnerId: p.partnerEntry.partnerId, type: p.partnerEntry.type, label: name(p.partnerEntry.partner.person) };
  return null;
}

/** Mieter, gelernte IBANs und frühere Zuordnungen: einmal laden, für alle Umsätze der Liste nutzen. */
async function suggestContext(tenantId: string) {
  const [leases, assigned, past] = await Promise.all([
    prisma.lease.findMany({
      where: { tenantId },
      select: { id: true, paymentReference: true, startDate: true, endDate: true, unit: { select: { label: true } }, renters: { select: { person: PERSON } } },
    }),
    prisma.payment.findMany({
      where: { tenantId, direction: "EINGANG", counterpartyIban: { not: null }, charge: { leaseId: { not: null } } },
      orderBy: { date: "asc" }, select: { counterpartyIban: true, charge: { select: { leaseId: true } } },
    }),
    prisma.payment.findMany({
      where: {
        tenantId, splitFromId: null, reviewedAt: { not: null },
        OR: [{ costEntry: { isNot: null } }, { partnerEntry: { isNot: null } }, { transferAccountId: { not: null } }, { costBookings: { some: {} } }],
      },
      orderBy: { date: "desc" }, take: 3000, include: INCLUDE,
    }),
  ]);
  const learned = new Map<string, string>();
  for (const a of assigned) {
    const k = ibanKey(a.counterpartyIban);
    if (k && a.charge?.leaseId) learned.set(k, a.charge.leaseId); // jüngste Zuordnung gewinnt
  }
  return {
    leases: leases.map((l): SuggestLease & { who: string } => ({
      id: l.id, unitLabel: l.unit.label, paymentReference: l.paymentReference, startDate: l.startDate, endDate: l.endDate,
      payers: l.renters.map((r) => r.person), who: l.renters.map((r) => name(r.person)).join(", "),
    })),
    learned,
    past: past.flatMap((p): Past<Target>[] => {
      const target = targetOf(p);
      return target ? [{ ...p, amount: Number(p.amount), target }] : [];
    }),
  };
}
type Context = Awaited<ReturnType<typeof suggestContext>>;

export type Suggestion =
  | { kind: "rent"; leaseId: string; why: LeaseWhy; label: string; who: string }
  | { kind: "past"; target: Target; date: Date; /** bisherige Summe, wenn eine frühere Aufteilung nicht mehr aufgeht */ was: number | null };

function suggestionFor(p: Row, ctx: Context): Suggestion | null {
  const x = { ...p, amount: bankAmount(p) };
  const lease = suggestLease(x, ctx.leases, ctx.learned);
  if (lease) {
    const l = ctx.leases.find((y) => y.id === lease.leaseId)!;
    return { kind: "rent", ...lease, label: l.unitLabel, who: l.who };
  }
  const past = suggestPast(x, ctx.past);
  if (!past) return null;
  const amounts = past.target.kind === "cost" ? past.target.parts.map((c) => c.amount) : [];
  const was = amounts.length > 1 && !splitFits(x.amount, amounts) ? cents(amounts.reduce((s, a) => s + a, 0)) : null;
  return { kind: "past", target: past.target, date: past.date, was };
}

/** Nur einer Maßnahme zugeordnet zählt nicht: ohne Konto fehlt der Betrag in Abrechnung und Anlage V. */
export const isAssigned = (p: Row) =>
  !!(p.charge || p.splits.length || p.costEntry || p.costBookings.length || p.partnerEntry || p.transferAccount || p.expenseRule);

/** Ansicht, in der ein Umsatz steht (Aufruf nur mit id). */
export async function reviewViewOf(tenantId: string, id: string): Promise<ReviewView | null> {
  for (const v of REVIEW_VIEWS) if (await prisma.payment.count({ where: { AND: [reviewWhere(tenantId, v), { id }] } })) return v;
  return null;
}

/** Liste einer Ansicht mit Status, Vorschlag und den Zahlen aller Ansichten; `id` ist auch jenseits der ersten 200 dabei. */
export async function reviewList(tenantId: string, view: ReviewView, id?: string) {
  const [rows, ctx, ...counts] = await Promise.all([
    prisma.payment.findMany({
      where: reviewWhere(tenantId, view),
      orderBy: [
        ...(view === "flagged" ? [{ flagDueAt: { sort: "asc", nulls: "last" } } as const] : []),
        ...(view === "done" ? [{ date: "desc" } as const, { createdAt: "desc" } as const] : [{ date: "asc" } as const, { createdAt: "asc" } as const]),
      ],
      take: 200, include: INCLUDE,
    }),
    suggestContext(tenantId),
    ...REVIEW_VIEWS.map((v) => prisma.payment.count({ where: reviewWhere(tenantId, v) })),
  ]);
  if (id && !rows.some((p) => p.id === id)) {
    const p = await prisma.payment.findFirst({ where: { AND: [reviewWhere(tenantId, view), { id }] }, include: INCLUDE });
    if (p) rows.unshift(p);
  }
  return {
    counts: Object.fromEntries(REVIEW_VIEWS.map((v, i) => [v, counts[i]])) as Record<ReviewView, number>,
    items: rows.map((p) => ({ p, state: paymentState(p), assigned: isAssigned(p), suggestion: isAssigned(p) ? null : suggestionFor(p, ctx) })),
  };
}
export type ReviewItem = Awaited<ReturnType<typeof reviewList>>["items"][number];

export type RentLease = { id: string; label: string; who: string; rows: (RentRow & { isNew?: boolean })[] };

/** Offene Posten je Vertrag; fehlt die Sollstellung des Zahlungs- oder Folgemonats, wird sie als neue Zeile angeboten. */
async function rentLeases(tenantId: string, p: Row, suggested: string | null): Promise<RentLease[]> {
  const [leases, charges, tenant] = await Promise.all([
    prisma.lease.findMany({
      where: { tenantId },
      include: {
        unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
        renters: { select: { person: { select: { firstName: true, lastName: true } } } },
        components: true, adjustments: true, reductions: true,
      },
    }),
    prisma.charge.findMany({
      where: { tenantId },
      select: {
        id: true, type: true, period: true, amount: true, leaseId: true, areaAllocationId: true,
        areaAllocation: { select: { label: true, person: { select: { firstName: true, lastName: true } } } },
        payments: { select: { id: true, splitFromId: true, amount: true } },
      },
    }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { splitRentCharges: true } }),
  ]);
  const month = (d: Date) => d.toISOString().slice(0, 7);
  const groups = new Map<string, RentLease["rows"]>();
  const booked = new Set<string>(); // Vertrag|Monat mit Miet-Sollstellung
  const areas = new Map<string, { label: string; who: string }>();
  for (const c of charges) {
    const key = c.leaseId ?? (c.areaAllocationId ? `area:${c.areaAllocationId}` : null);
    if (!key) continue;
    if (!c.leaseId && c.areaAllocation) areas.set(key, { label: c.areaAllocation.label ?? "", who: c.areaAllocation.person ? name(c.areaAllocation.person) : "" });
    if (c.type === "MIETE" || c.type === "NEBENKOSTEN") booked.add(`${key}|${month(c.period)}`);
    // ohne den Anteil dieses Umsatzes (nicht per NOT in der Abfrage: splitFromId ist meist NULL und fiele heraus)
    const others = c.payments.filter((x) => x.id !== p.id && x.splitFromId !== p.id);
    const open = cents(Number(c.amount) - others.reduce((s, x) => s + Number(x.amount), 0));
    if (open > 0.004) groups.set(key, [...(groups.get(key) ?? []), { id: c.id, month: month(c.period), type: c.type, open }]);
  }
  const manyProperties = new Set(leases.map((l) => l.unit.building.property.name)).size > 1;
  const y = p.date.getUTCFullYear();
  const mo = p.date.getUTCMonth();
  const out: (RentLease & { ended: boolean })[] = leases.map((l) => {
    const rows = groups.get(l.id) ?? [];
    for (const at of [new Date(Date.UTC(y, mo, 1)), new Date(Date.UTC(y, mo + 1, 1))]) {
      if (booked.has(`${l.id}|${month(at)}`)) continue;
      for (const c of monthCharges(l, at.getUTCFullYear(), at.getUTCMonth(), !!tenant?.splitRentCharges))
        rows.push({ id: `new:${month(at)}:${c.type}`, month: month(at), type: c.type, open: c.amount, isNew: true });
    }
    return {
      id: l.id, label: manyProperties ? `${l.unit.building.property.name} · ${l.unit.label}` : l.unit.label, who: l.renters.map((r) => name(r.person)).join(", "),
      rows: rows.sort((a, b) => a.month.localeCompare(b.month)), ended: !!l.endDate && l.endDate < p.date,
    };
  });
  for (const [id, a] of areas) if (groups.has(id)) out.push({ id, ...a, rows: groups.get(id)!, ended: false });
  return out
    .filter((l) => l.rows.length > 0 || l.id === suggested)
    .sort((a, b) => Number(a.ended) - Number(b.ended) || a.label.localeCompare(b.label, "de", { numeric: true }))
    .map(({ id, label, who, rows }) => ({ id, label, who, rows }));
}

/** Auswahllisten für die Zuordnung eines Umsatzes. */
export async function reviewDetail(tenantId: string, item: ReviewItem) {
  const { p, suggestion } = item;
  const [rent, properties, units, accounts, types, overrides, keys, measures, partners, contractors, ownAccounts, contracts, rules, same] = await Promise.all([
    p.direction === "EINGANG" ? rentLeases(tenantId, p, suggestion?.kind === "rent" ? suggestion.leaseId : null) : Promise.resolve([]),
    // Häuser nur bei Objekten mit mehreren (ohne WEG, dort grenzt die Untergemeinschaft ab)
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true, management: true, buildings: { select: { id: true, name: true }, orderBy: { name: "asc" } } } }),
    prisma.unit.findMany({
      where: { tenantId }, orderBy: { label: "asc" },
      select: { id: true, label: true, building: { select: { propertyId: true } }, leases: { select: { renters: { select: { person: { select: { lastName: true } } } } } } },
    }),
    prisma.costAccount.findMany({
      where: { tenantId },
      select: { id: true, number: true, name: true, costType: true, active: true, method: true, umlagefaehig: true, method2: true, share1Pct: true, s35aKind: true, s35aPct: true },
    }),
    loadCostTypes(tenantId),
    prisma.propertyKeySetting.findMany({ where: { tenantId }, select: { propertyId: true, choice: true, method: true, keyId: true, method2: true, key2Id: true, share1Pct: true } }),
    prisma.allocationKey.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    prisma.unitMeasure.findMany({
      where: { tenantId }, orderBy: { startDate: "desc" }, take: 100,
      select: { id: true, title: true, unitId: true, propertyId: true, buildingId: true, unit: { select: { label: true } }, property: { select: { name: true } } },
    }),
    prisma.propertyPartner.findMany({ where: { tenantId }, select: { id: true, property: { select: { name: true } }, person: { select: { firstName: true, lastName: true } } } }),
    prisma.contractor.findMany({ where: { tenantId, bankName: { not: null } }, select: { name: true, bankName: true } }),
    prisma.account.findMany({ where: { tenantId, type: { in: ["BANK", "KAUTION", "RUECKLAGE"] }, id: { not: p.accountId ?? "" } }, select: { id: true, name: true } }),
    prisma.contract.findMany({ where: { tenantId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, iban: true, accountChoice: true, propertyId: true } }),
    p.expectedAmount != null && !p.expenseRule
      ? prisma.expenseRule.findMany({ where: { tenantId, active: true }, include: { parts: { orderBy: { position: "asc" } } } })
      : Promise.resolve([]),
    p.counterpartyIban
      ? prisma.payment.findMany({ where: { tenantId, id: { not: p.id }, counterpartyIban: p.counterpartyIban, direction: p.direction }, orderBy: { date: "desc" }, take: 200, select: { reference: true } })
      : Promise.resolve([]),
  ]);
  const past = suggestion?.kind === "past" && suggestion.target.kind === "cost" ? suggestion.target.parts : [];
  const iban = ibanKey(p.counterpartyIban);
  const contract = p.contract?.id ?? (iban ? contracts.find((c) => ibanKey(c.iban) === iban)?.id : undefined) ?? "";
  const byContract = contracts.find((c) => c.id === contract);
  // Wohnung aus dem Text: Nachname eines (auch früheren) Mieters
  const text = `${p.reference ?? ""} ${p.counterparty ?? ""}`.toLowerCase();
  const unitHit = units.find((u) => u.leases.some((l) => l.renters.some((r) => r.person.lastName.length >= 4 && text.includes(r.person.lastName.toLowerCase()))));
  const only = properties.length === 1 ? properties[0].id : "";
  const propertyId = byContract?.propertyId ?? unitHit?.building.propertyId ?? only;
  // Ziel: u:<Wohnung>, b:<Haus> oder p:<Objekt>
  const place = (unitId: string | null | undefined, id: string, buildingId?: string | null) =>
    unitId ? `u:${unitId}` : buildingId ? `b:${buildingId}` : id ? `p:${id}` : "";
  const rule = findRule(rules, { ...p, amount: Number(p.amount) });
  const total = bankAmount(p);
  // Betrag null = von Hand eintragen, weil die Aufteilung nicht mehr aufgeht
  const lines: { account: string; place: string; amount: number | null; measureId: string }[] = p.measureCosts.length
    ? p.measureCosts.map((c) => ({
        account: past[0]?.account ?? "type:INSTANDHALTUNG", place: place(c.measure.unitId, c.measure.propertyId, c.measure.buildingId), amount: p.measureCosts.length > 1 ? Number(c.amount) : total, measureId: c.measureId,
      }))
    : rule && rule.parts.length > 1
      ? rule.parts.map((x) => ({ account: accountChoice({ accountId: x.accountId, type: x.costType }), place: place(x.unitId, rule.propertyId, rule.buildingId), amount: null, measureId: "" }))
      : past.length > 1
        ? past.map((x) => ({ account: x.account, place: place(x.unitId, x.propertyId, x.buildingId), amount: suggestion?.kind === "past" && suggestion.was != null ? null : x.amount, measureId: "" }))
        : [{ account: past[0]?.account ?? byContract?.accountChoice ?? "", place: past[0] ? place(past[0].unitId, past[0].propertyId, past[0].buildingId) : place(unitHit?.id, propertyId), amount: total, measureId: "" }];
  return {
    rent,
    properties: properties.map(({ management, buildings, ...x }) => ({
      ...x,
      buildings: management !== "WEG" && buildings.length > 1 ? buildings : [],
      units: units.filter((u) => u.building.propertyId === x.id).map((u) => ({ id: u.id, label: u.label })),
    })),
    accounts, types, overrides, keys,
    measures: measures.map((m) => ({ id: m.id, label: [m.title, m.unit?.label ?? m.property.name].join(" · "), place: place(m.unitId, m.propertyId, m.buildingId) })),
    partners: partners.map((x) => ({ id: x.id, label: `${name(x.person)} · ${x.property.name}` })),
    ownAccounts,
    contracts: contracts.map((c) => ({ id: c.id, label: c.name })),
    contractor: contractors.find((c) => matchesTerms(p, bankTerms(c.bankName)))?.name ?? null,
    suggest: { lines, contractId: contract, ruleText: ruleNumber(p.reference, same.map((x) => x.reference)) },
  };
}
export type ReviewDetail = Awaited<ReturnType<typeof reviewDetail>>;
