import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { ApiWriteError } from "@/lib/api-error";
import { day, flag, pick, ref, YEAR, type ActionOp } from "@/lib/api-actions";
import { partnerBalance } from "@/lib/partners";
import { loadLineStates } from "@/server/statement-lines";
import { statementFor } from "@/server/statement-runs";

// Berechnungen und Auswertungen der Oberfläche als lesende Operationen für REST/MCP.

const missing = (what: string) => new ApiWriteError(`${what} nicht gefunden`, 404);
const read = (description: string, params: ActionOp["params"], required: string[], run: ActionOp["run"]): ActionOp => ({ description, params, required, readOnly: true, run });
const date = (v: unknown) => (v ? new Date(String(v)) : null);
const PROPERTY = { propertyId: ref("Property") };
const VIEWS = ["open", "auto", "flagged", "skipped", "done"] as const;
const who = (r: { person: { firstName: string; lastName: string } }[]) => r.map((x) => `${x.person.firstName} ${x.person.lastName}`.trim()).join(", ");

/** Abrechnung mit festgeschriebenem Stand; auch für get_statement und GET /api/v1/statement. */
export async function readStatement(tenantId: string, propertyId: string, year: number, items = false) {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) throw new ApiWriteError("year: Jahr erwartet", 400);
  const { st, run } = await statementFor(tenantId, propertyId, year);
  if (!st.property) throw missing("Objekt");
  const states = run ? await loadLineStates(tenantId, st, run) : null;
  const lines = new Map(run?.lines.map((l) => [l.key, l]));
  return {
    property: { id: st.property.id, name: st.property.name }, year,
    period: { label: st.period.label, text: st.period.text, startMonth: st.period.startMonth },
    // null = live berechnet, sonst der eingefrorene Stand
    run: run ? { id: run.id, finalizedAt: run.finalizedAt } : null,
    totalUmlage: st.totalUmlage,
    costs: st.costs.map((c) => ({ id: c.id, type: c.type, account: c.account, amount: c.amount, method: c.method, umlagefaehig: c.umlagefaehig })),
    units: st.units.map((u) => {
      const l = lines.get(u.key), s = l && states?.get(l.id);
      return {
        key: u.key, unitId: u.id, unit: u.label, leaseId: u.leaseId, renters: u.renterNames, timeShare: u.timeShare, flatRate: u.flatRate,
        allocated: u.allocated, prepayment: u.prepayment, reduction: u.reduction ?? 0, balance: u.balance, ...(items ? { items: u.items } : {}),
        ...(l ? { lineId: l.id, sentAt: l.sentAt, deliveredAt: l.deliveredAt, creditStatus: l.creditStatus, chargeId: l.chargeId, charge: s?.charge ?? null, payoutCandidates: s?.payoutCandidates ?? [], prepaymentProposal: s?.prepayment ?? null } : {}),
      };
    }),
  };
}

export const READ_OPS: Record<string, ActionOp> = {
  review_list: read(
    "Prüfliste der Umsätze mit Vorschlag und Anzahl je Ansicht: open (offen), auto (automatisch zugeordnet), flagged (zur Prüfung), skipped, done. Höchstens 200, älteste zuerst; alle Umsätze mit Filtern: list_payments.",
    { view: pick(VIEWS, "Standard open") }, [],
    async (_fd, a, p) => {
      const { reviewList } = await import("@/server/payment-review");
      const view = (a.view || "open") as (typeof VIEWS)[number];
      const r = await reviewList(p.tenantId, view);
      return {
        view, counts: r.counts,
        items: r.items.map((i) => ({
          paymentId: i.p.id, date: i.p.date, amount: i.p.amount, direction: i.p.direction, counterparty: i.p.counterparty, counterpartyIban: i.p.counterpartyIban, reference: i.p.reference,
          state: i.state, assigned: i.assigned, expectedAmount: i.p.expectedAmount, flagNote: i.p.flagNote, flagDueAt: i.p.flagDueAt, suggestion: i.suggestion,
        })),
      };
    },
  ),
  review_detail: read(
    "Ein Umsatz mit Vorschlag und passenden Zielen: offene Posten je Vertrag (chargeId = id der Zeile), vorgeschlagene Kostenzeilen. Grundlage für review_rent und review_cost.",
    { paymentId: ref("Payment"), all: flag("auch alle Konten, Objekte, Verträge und Maßnahmen zur Auswahl") }, ["paymentId"],
    async (_fd, a, p) => {
      const { reviewDetail, reviewList, reviewViewOf } = await import("@/server/payment-review");
      const id = String(a.paymentId), view = await reviewViewOf(p.tenantId, id);
      const item = view && (await reviewList(p.tenantId, view, id)).items.find((i) => i.p.id === id);
      if (!item) throw new ApiWriteError("Umsatz nicht gefunden (Teilbuchungen über den Hauptumsatz öffnen)", 404);
      const { rent, partners, ownAccounts, suggest, contractor, ...lists } = await reviewDetail(p.tenantId, item);
      return { payment: item.p, state: item.state, assigned: item.assigned, suggestion: item.suggestion, suggest, contractor, rent, partners, ownAccounts, ...(a.all === true || a.all === "true" ? lists : {}) };
    },
  ),
  partner_balances: read(
    "Gesellschafterkonten je Objekt: Anteil, Forderungen, Einlagen, Auslagen, Erstattungen, Entnahmen, offene Beträge. Einzelbuchungen: list_records partner-entry.",
    PROPERTY, [],
    async (_fd, a, p) => {
      const rows = await prisma.propertyPartner.findMany({
        where: { tenantId: p.tenantId, ...(a.propertyId ? { propertyId: String(a.propertyId) } : {}) }, orderBy: [{ propertyId: "asc" }, { share: "desc" }],
        include: { property: { select: { name: true } }, person: { select: { firstName: true, lastName: true } }, entries: { select: { type: true, amount: true } } },
      });
      const partners = rows.map((r) => ({ ...r, share: Number(r.share) }));
      return {
        properties: [...new Set(partners.map((r) => r.propertyId))].map((propertyId) => {
          const own = partners.filter((r) => r.propertyId === propertyId);
          return {
            propertyId, property: own[0].property.name,
            partners: own.map((r) => ({ partnerId: r.id, personId: r.personId, name: who([r]), share: r.share, validFrom: r.validFrom, validTo: r.validTo, ...partnerBalance(r.entries) })),
          };
        }),
      };
    },
  ),
  rent_increase_candidates: read(
    "Mögliche Mieterhöhungen (§ 558 BGB) aller Wohnungen: aktuelle Miete, Vergleichsmiete laut Mietspiegel, Sperrfrist, Kappungsgrenze, Vorschlag; blocked = Staffel- oder Indexmiete.",
    {}, [],
    async (_fd, _a, p) => {
      const { rentIncreaseCandidates } = await import("@/server/rent-index");
      const r = await rentIncreaseCandidates(p.tenantId);
      type L = (typeof r.candidates)[number]["lease"];
      const of = (l: L) => ({ leaseId: l.id, unitId: l.unit.id, unit: l.unit.label, propertyId: l.unit.building.property.id, property: l.unit.building.property.name });
      return {
        candidates: r.candidates.map(({ lease, index, ...x }) => ({ ...of(lease), ...x, index: index ? { id: index.id, name: index.name } : null })),
        blocked: r.blocked.map(({ lease, ...x }) => ({ ...of(lease), ...x })),
      };
    },
  ),
  unit_comparative_rent: read("Vergleichsmiete einer Einheit laut Mietspiegel oder eigener Angabe, z. B. für die Neuvermietung.", { unitId: ref("Unit"), at: day("Stichtag, Standard heute") }, ["unitId"], async (_fd, a, p) => {
    const { unitComparative } = await import("@/server/rent-index");
    return (await unitComparative(p.tenantId, String(a.unitId), date(a.at) ?? new Date())) ?? { area: null, index: null, comp: null };
  }),
  list_deadlines: read("Alle Fristen und Termine eines Zeitraums (Vertragsende, Mietstufen, Abrechnungsfrist, Versicherungen, Wartung, Eichung, Bankfreigabe, Wiedervorlagen …). Standard: die nächsten 90 Tage.", { from: day(), to: day() }, [], async (_fd, a, p) => {
    const { loadDeadlines } = await import("@/server/deadlines");
    const now = new Date(new Date().toISOString().slice(0, 10)), from = date(a.from) ?? now, to = date(a.to) ?? new Date(+from + 90 * 86_400_000);
    if (to < from) throw new ApiWriteError("to: liegt vor from", 400);
    const t = await getTranslations({ locale: "de" });
    return { from, to, deadlines: (await loadDeadlines(p.tenantId, from, to, true)).map((d) => ({ kind: d.kind, date: d.date, text: t(`deadline.${d.kind}`, d.params), id: d.id, ...d.params })) };
  }),
  property_yield: read("Rendite eines Objekts: Kennzahlen und Jahresreihe (Miete, Kosten, Zins, Tilgung, Restschuld).", PROPERTY, ["propertyId"], async (_fd, a, p) => {
    const { computePropertyYield } = await import("@/server/yield");
    const r = await computePropertyYield(p.tenantId, String(a.propertyId));
    if (!r) throw missing("Objekt");
    return { kpis: r.kpis, basisYear: r.basisYear, annualRentPlanned: r.annualRentPlanned, years: r.years };
  }),
  tax_report: read("Anlage V eines Objekts und Kalenderjahres: Einnahmen, Werbungskosten, Überschuss. Als CSV: get_file anlage-v.", { ...PROPERTY, year: YEAR }, ["propertyId", "year"], async (_fd, a, p) => {
    const { computeAnlageV } = await import("@/server/tax");
    const r = await computeAnlageV(p.tenantId, String(a.propertyId), Number(a.year));
    if (!r) throw missing("Objekt");
    return r;
  }),
  income_expenses: read("Einnahmen-Ausgaben-Journal eines Objekts und Kalenderjahres mit Konten und Summen. Als CSV: get_file ea.", { ...PROPERTY, year: YEAR }, ["propertyId", "year"], async (_fd, a, p) => {
    const { loadEa } = await import("@/server/ea");
    const t = await getTranslations({ locale: "de" });
    return loadEa(p.tenantId, String(a.propertyId), Number(a.year), { type: (k) => t(`costType.${k}`), income: (k) => t(`ea.kind.${k}`) });
  }),
  weg_statement: read("Hausgeldabrechnung einer WEG: Kosten, Anteil, Hausgeld und Saldo je Eigentümer, Rücklagenstände.", { ...PROPERTY, year: YEAR }, ["propertyId", "year"], async (_fd, a, p) => {
    const { computeWeg } = await import("@/server/weg");
    const r = await computeWeg(p.tenantId, String(a.propertyId), Number(a.year));
    if (!r.property) throw new ApiWriteError("WEG-Objekt nicht gefunden", 404);
    return {
      property: { id: r.property.id, name: r.property.name }, year: Number(a.year), actualTotal: r.actualTotal, scopes: r.scopes, unassigned: r.unassigned,
      owners: r.owners.map((o) => ({ ownerId: o.id, personId: o.personId, name: who([o]), unitId: o.unitId, unit: o.unit.label, share: o.share, ...o.line })),
      costs: r.costs.map((c) => ({ id: c.id, type: c.type, amount: c.amount, method: c.method, subcommunityId: c.subcommunityId })),
      reserves: r.reserves.map((x) => ({ id: x.r.id, name: x.r.name, balance: x.balance, yearEndBalance: x.yearEndBalance })),
    };
  }),
  key_overview: read("Umlageschlüssel eines Objekts zum Stichtag: je Einheit Flächen, Zimmer, Personen, MEA und Werte der eigenen Schlüssel.", { ...PROPERTY, at: day("Stichtag, Standard heute") }, ["propertyId"], async (_fd, a, p) => {
    const { loadKeyOverview } = await import("@/server/key-overview");
    return loadKeyOverview(p.tenantId, String(a.propertyId), date(a.at) ?? new Date());
  }),
};
