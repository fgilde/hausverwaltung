import { prisma } from "@/lib/prisma";
import { plain } from "@/lib/api-model";
import { accountLabel } from "@/lib/cost-account";
import { contentSnippet } from "@/lib/search-snippet";
import { recurringComponentAmountAt } from "@/lib/rent-components";

// Geteilte, mandanten-gescopte Datenschicht für REST-API und MCP-Server.
// Alle Funktionen erhalten die tenantId aus dem authentifizierten Token.

const num = (d: unknown) => (d == null ? null : Number(d as number));

export async function listProperties(tenantId: string) {
  const rows = await prisma.property.findMany({
    where: { tenantId },
    include: { buildings: { include: { _count: { select: { units: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    street: p.street,
    zip: p.zip,
    city: p.city,
    type: p.type,
    management: p.management,
    billingStartMonth: p.billingStartMonth, // Abrechnungszeitraum ab Monat (1 = Kalenderjahr)
    units: p.buildings.reduce((a, b) => a + b._count.units, 0),
  }));
}

export async function getProperty(tenantId: string, id: string) {
  const p = await prisma.property.findFirst({
    where: { id, tenantId },
    include: {
      buildings: { include: { units: true } }, subcommunities: { select: { id: true, name: true, units: { select: { id: true } } } },
      landParcels: { orderBy: { createdAt: "asc" } }, landEntries: { orderBy: [{ section: "asc" }, { createdAt: "asc" }] }, acquisition: true,
    },
  });
  if (!p) return null;
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  return {
    id: p.id,
    name: p.name,
    street: p.street,
    zip: p.zip,
    city: p.city,
    type: p.type,
    management: p.management,
    meaTotal: p.meaTotal,
    buildings: p.buildings.map((b) => ({
      id: b.id,
      name: b.name,
      units: b.units.map((u) => ({
        id: u.id, label: u.label, type: u.type, area: num(u.area), mea: u.mea, subcommunityId: u.subcommunityId, excludeFromOccupancy: u.excludeFromOccupancy,
      })),
    })),
    // Untergemeinschaften (#134): IDs für subcommunityId an Kosten, Rücklagen, Beschlüssen
    subcommunities: p.subcommunities.map((s) => ({ id: s.id, name: s.name, unitIds: s.units.map((u) => u.id) })),
    // Grundbuch: Flurstücke (land-parcel), Abteilung II/III (land-register-entry), Erwerb (acquisition)
    landParcels: p.landParcels.map((x) => ({
      id: x.id, court: x.court, district: x.district, sheet: x.sheet, entryNo: x.entryNo, gemarkung: x.gemarkung, flur: x.flur, parcel: x.parcel, use: x.use, area: num(x.area),
      landValue: num(x.landValue), landValueDate: day(x.landValueDate), landValueZone: x.landValueZone,
    })),
    landEntries: p.landEntries.map((x) => ({
      id: x.id, section: x.section, entryNo: x.entryNo, kind: x.kind, beneficiary: x.beneficiary, amount: num(x.amount), currency: x.currency,
      registeredAt: day(x.registeredAt), deletedAt: day(x.deletedAt), note: x.note, documentId: x.documentId,
    })),
    acquisition: p.acquisition && {
      id: p.acquisition.id, type: p.acquisition.type, notary: p.acquisition.notary, deedNo: p.acquisition.deedNo, deedDate: day(p.acquisition.deedDate),
      possessionDate: day(p.acquisition.possessionDate), documentId: p.acquisition.documentId, note: p.acquisition.note,
    },
  };
}

export async function listUnits(tenantId: string) {
  const rows = await prisma.unit.findMany({
    where: { tenantId },
    include: { building: { include: { property: { select: { name: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((u) => ({
    id: u.id,
    label: u.label,
    type: u.type,
    area: num(u.area),
    rooms: num(u.rooms),
    mea: u.mea,
    buildingId: u.buildingId,
    propertyId: u.building.propertyId,
    property: u.building.property.name,
    subcommunityId: u.subcommunityId,
    excludeFromOccupancy: u.excludeFromOccupancy,
    building: u.building.name,
    custom: u.custom,
  }));
}

// Telefonnummer nur aus Ziffern, ohne führende Nullen (00-Landesvorwahl, 0-Ortsvorwahl)
const phoneDigits = (v: string) => v.replace(/\D/g, "").replace(/^0+/, "");

/**
 * Gleiche Rufnummer trotz Schreibweise (#119): "+49 151 2345678" = "0151 2345678".
 * ponytail: Endungsvergleich ohne Landesvorwahl-Tabelle; +43 151 2345678 passt daher auch, libphonenumber falls nötig.
 */
export function phoneMatches(a: string | null | undefined, b: string | null | undefined) {
  const x = phoneDigits(a ?? "");
  const y = phoneDigits(b ?? "");
  return x.length >= 6 && y.length >= 6 && (x.endsWith(y) || y.endsWith(x));
}

export async function listPersons(tenantId: string, filter: { phone?: string; email?: string } = {}) {
  const email = filter.email?.trim();
  const rows = await prisma.person.findMany({
    where: { tenantId, ...(email ? { email: { equals: email, mode: "insensitive" as const } } : {}) },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return rows.filter((p) => !filter.phone || phoneMatches(p.phone, filter.phone)).map((p) => ({
    id: p.id,
    firstName: p.firstName,
    lastName: p.lastName,
    email: p.email,
    phone: p.phone,
    type: p.type,
  }));
}

export async function listLeases(tenantId: string) {
  const rows = await prisma.lease.findMany({
    where: { tenantId },
    include: {
      unit: { include: { building: { include: { property: { select: { name: true } } } } } },
      renters: { include: { person: { select: { firstName: true, lastName: true } } } },
      components: { select: { id: true, type: true, amount: true, effectiveDate: true, endDate: true, note: true } },
      deposit: { include: { deductions: true } },
      occupancies: { orderBy: { validFrom: "asc" } },
      residents: { include: { person: { select: { firstName: true, lastName: true } } } },
      reductions: { orderBy: { from: "asc" } },
    },
    orderBy: { startDate: "desc" },
  });
  return rows.map((l) => ({
    id: l.id,
    unitId: l.unitId,
    propertyId: l.unit.building.propertyId,
    property: l.unit.building.property.name,
    unit: l.unit.label,
    personIds: l.renters.map((r) => r.personId),
    tenants: l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()),
    renters: l.renters.map((r) => ({ id: r.id, personId: r.personId, name: `${r.person.firstName} ${r.person.lastName}`.trim(), moveIn: day(r.moveIn), moveOut: day(r.moveOut) })),
    rentCold: num(l.rentCold),
    personCount: l.personCount,
    paymentReference: l.paymentReference,
    components: l.components.map((c) => ({ id: c.id, note: c.note, type: c.type, amount: num(c.amount), effectiveDate: c.effectiveDate ? day(c.effectiveDate) : null, endDate: c.endDate ? day(c.endDate) : null })),
    // Kaution mit Abzügen, Belegung im Zeitverlauf, Mitbewohner
    deposit: l.deposit
      ? {
          id: l.deposit.id, type: l.deposit.type, amount: num(l.deposit.amount), accountId: l.deposit.accountId, interestRate: num(l.deposit.interestRate),
          receivedDate: day(l.deposit.receivedDate), returnedDate: day(l.deposit.returnedDate), note: l.deposit.note,
          deductions: l.deposit.deductions.map((x) => ({ id: x.id, kind: x.kind, label: x.label, amount: num(x.amount) })),
        }
      : null,
    occupancies: l.occupancies.map((o) => ({ id: o.id, validFrom: day(o.validFrom), persons: o.persons, note: o.note })),
    residents: l.residents.map((r) => ({
      id: r.id, personId: r.personId, name: r.name ?? (r.person ? `${r.person.firstName} ${r.person.lastName}`.trim() : null), moveIn: day(r.moveIn), moveOut: day(r.moveOut), counted: r.counted, note: r.note,
    })),
    // Mietminderungen (#265), ändern über Entität rent-reduction
    reductions: l.reductions.map((r) => ({
      id: r.id, from: day(r.from), to: r.to ? day(r.to) : null,
      pct: r.pct == null ? null : num(r.pct), amount: r.amount == null ? null : num(r.amount), warm: r.warm, reason: r.reason,
    })),
    startDate: l.startDate.toISOString().slice(0, 10),
    endDate: l.endDate ? l.endDate.toISOString().slice(0, 10) : null,
    custom: l.custom,
  }));
}

export async function listTickets(tenantId: string) {
  const rows = await prisma.ticket.findMany({
    where: { tenantId },
    include: {
      property: { select: { name: true } },
      unit: { select: { label: true } },
      assignee: { select: { name: true } },
      updates: { orderBy: { createdAt: "asc" } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    category: t.category,
    status: t.status,
    priority: t.priority,
    propertyId: t.propertyId,
    property: t.property?.name ?? null,
    unitId: t.unitId,
    unit: t.unit?.label ?? null,
    assignee: t.assignee?.name ?? null,
    dueDate: t.dueDate ? t.dueDate.toISOString().slice(0, 10) : null,
    visitAt: t.visitAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    // Verlauf (#100, #119): Statuswechsel, Termin, Kommentare
    updates: t.updates.map((u) => ({
      createdAt: u.createdAt.toISOString(),
      author: u.author,
      status: u.status,
      visitAt: u.visitAt?.toISOString() ?? null,
      message: u.message,
    })),
  }));
}

export async function listOpenItems(tenantId: string) {
  const charges = await prisma.charge.findMany({
    where: { tenantId },
    include: {
      payments: { select: { amount: true } },
      lease: { include: { unit: { include: { building: { include: { property: { select: { name: true } } } } } } } },
    },
    orderBy: { dueDate: "desc" },
  });
  const now = new Date();
  return charges
    .map((c) => {
      const paid = c.payments.reduce((a, p) => a + Number(p.amount), 0);
      const open = Number(c.amount) - paid;
      return {
        id: c.id,
        leaseId: c.leaseId,
        type: c.type,
        period: c.period.toISOString().slice(0, 10),
        dueDate: c.dueDate.toISOString().slice(0, 10),
        amount: Number(c.amount),
        open: Math.round(open * 100) / 100,
        overdue: open > 0.005 && c.dueDate < now,
        property: c.lease?.unit.building.property.name ?? null,
      };
    })
    .filter((c) => c.open > 0.005);
}

export async function createTicket(
  tenantId: string,
  data: { title: string; description?: string; propertyId?: string; priority?: string },
) {
  const propertyId =
    data.propertyId &&
    (await prisma.property.findFirst({ where: { id: data.propertyId, tenantId }, select: { id: true } }))
      ? data.propertyId
      : null;
  const created = await prisma.ticket.create({
    data: {
      tenantId,
      title: data.title,
      description: data.description ?? null,
      propertyId,
      priority: (data.priority as "NIEDRIG" | "MITTEL" | "HOCH") ?? "MITTEL",
    },
  });
  return { id: created.id, title: created.title, status: created.status };
}

export async function createPerson(
  tenantId: string,
  data: { firstName?: string; lastName: string; email?: string; phone?: string; type?: string },
) {
  const created = await prisma.person.create({
    data: {
      tenantId,
      firstName: data.firstName ?? "",
      lastName: data.lastName,
      email: data.email ?? null,
      phone: data.phone ?? null,
      type: (data.type as "MIETER" | "EIGENTUEMER" | "INTERESSENT" | "HANDWERKER" | "MAKLER" | "BANK" | "SONSTIGE") ?? "SONSTIGE",
    },
  });
  return { id: created.id, firstName: created.firstName, lastName: created.lastName };
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const propSel = { property: { select: { name: true } } };

export async function listOwners(tenantId: string) {
  const rows = await prisma.owner.findMany({
    where: { tenantId },
    include: {
      person: { select: { firstName: true, lastName: true } },
      unit: { include: { building: { include: { property: { select: { name: true } } } } } },
    },
  });
  return rows.map((o) => ({
    id: o.id,
    personId: o.personId,
    person: `${o.person.firstName} ${o.person.lastName}`.trim(),
    unitId: o.unitId,
    unit: o.unit.label,
    propertyId: o.unit.building.propertyId,
    property: o.unit.building.property.name,
    share: o.share,
  }));
}

/**
 * Zähler mit Ablesehistorie (neueste zuerst) und Zählerwechsel (#141). Ohne Filter alle Ablesungen;
 * `since`/`until` (YYYY-MM-DD) grenzen ein, `limit` begrenzt je Zähler. `lastReading` bleibt für alte Clients.
 */
export async function listMeters(tenantId: string, f: { meterId?: string; since?: string; until?: string; limit?: number } = {}) {
  const date = { ...(f.since ? { gte: new Date(f.since) } : {}), ...(f.until ? { lte: new Date(`${f.until}T23:59:59Z`) } : {}) };
  const rows = await prisma.meter.findMany({
    where: { tenantId, ...(f.meterId ? { id: f.meterId } : {}) },
    include: {
      unit: { include: { building: { include: { property: { select: { name: true } } } } } },
      property: { select: { id: true, name: true } },
      building: { select: { name: true } },
      readings: { where: Object.keys(date).length ? { date } : {}, orderBy: { date: "desc" }, ...(f.limit ? { take: f.limit } : {}) },
      replacedBy: { select: { id: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const now = new Date();
  return rows.map((m) => ({
    id: m.id,
    type: m.type,
    serialNo: m.serialNo,
    radioId: m.radioId,
    calibratedUntil: day(m.calibratedUntil),
    // Haupt-/Allgemeinzähler hängen ohne Einheit direkt am Objekt (#162)
    unitId: m.unitId,
    unit: m.unit?.label ?? null,
    propertyId: m.propertyId ?? m.unit?.building.propertyId ?? null,
    property: m.property?.name ?? m.unit?.building.property.name ?? null,
    // Gebäude: bei Zählern einer Einheit deren Gebäude, bei Zählern am Objekt das zugeordnete (sonst null)
    buildingId: m.buildingId ?? m.unit?.buildingId ?? null,
    building: m.building?.name ?? m.unit?.building.name ?? null,
    location: m.location,
    tags: m.tags,
    createdAt: m.createdAt.toISOString(),
    installedAt: day(m.installedAt),
    removedAt: day(m.removedAt),
    active: !m.removedAt || m.removedAt > now,
    replacesId: m.replacesId,
    replacedById: m.replacedBy?.id ?? null,
    lastReading: m.readings[0] ? { date: day(m.readings[0].date), value: num(m.readings[0].value) } : null,
    readings: m.readings.map((r) => ({ id: r.id, date: day(r.date), value: num(r.value), reason: r.reason, note: r.note })),
  }));
}

/** Kostenpositionen (#135) je Objekt/Jahr mit Festanteilen (#133); Grundlage von Abrechnung und Anlage V. */
export async function listCosts(tenantId: string, f: { propertyId?: string; year?: number } = {}) {
  const rows = await prisma.costEntry.findMany({
    where: { tenantId, ...(f.propertyId ? { propertyId: f.propertyId } : {}), ...(f.year ? { year: f.year } : {}) },
    include: {
      unitShares: { include: { unit: { select: { label: true } } } },
      account: { select: { number: true, name: true } },
      _count: { select: { documents: true, bookings: true } },
    },
    orderBy: [{ year: "desc" }, { type: "asc" }],
  });
  return rows.map((c) => ({
    id: c.id,
    propertyId: c.propertyId,
    year: c.year,
    type: c.type,
    accountId: c.accountId, // Kontenplan (#202, #203); null = Standardkonto der Kostenart
    account: c.account ? accountLabel(c.account) : null,
    taxDeductible: num(c.taxDeductible), // Werbungskosten Anlage V, null = voller Betrag (#205)
    amount: num(c.amount),
    method: c.method,
    umlagefaehig: c.umlagefaehig,
    subcommunityId: c.subcommunityId,
    buildingId: c.buildingId, // nur Einheiten dieses Gebäudes, null = ganzes Objekt
    unitTypes: c.unitTypes,
    consumptionSharePct: c.consumptionSharePct,
    co2Cost: num(c.co2Cost),
    co2Kg: c.co2Kg,
    externalProvider: c.externalProvider,
    externalDate: day(c.externalDate),
    serviceStart: day(c.serviceStart),
    serviceEnd: day(c.serviceEnd),
    note: c.note,
    unitShares: c.unitShares.map((s) => ({ unitId: s.unitId, unit: s.unit.label, value: num(s.value) })),
    documentCount: c._count.documents,
    bookingCount: c._count.bookings, // Einzelbuchungen (#204), Details über list_cost_bookings
  }));
}

/** Einzelbuchungen einer Kostenposition (#204), ohne costId alle. */
export async function listCostBookings(tenantId: string, costId?: string) {
  const rows = await prisma.costBooking.findMany({ where: { tenantId, ...(costId ? { costEntryId: costId } : {}) }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] });
  return rows.map((b) => ({ id: b.id, costEntryId: b.costEntryId, date: day(b.date), amount: num(b.amount), text: b.text, paymentId: b.paymentId, externalId: b.externalId }));
}

/** Eigener Kontenplan (#202, #203) mit Anzahl der zugeordneten Kostenpositionen. */
export async function listCostAccounts(tenantId: string) {
  const [rows, usage] = await Promise.all([
    prisma.costAccount.findMany({ where: { tenantId }, orderBy: [{ number: "asc" }, { name: "asc" }] }),
    prisma.costEntry.groupBy({ by: ["accountId"], where: { tenantId, accountId: { not: null } }, _count: true }),
  ]);
  const used = new Map(usage.map((u) => [u.accountId, u._count]));
  return rows.map((a) => ({ id: a.id, number: a.number, name: a.name, costType: a.costType, active: a.active, costCount: used.get(a.id) ?? 0 }));
}

export async function listAccounts(tenantId: string) {
  const rows = await prisma.account.findMany({
    where: { tenantId },
    include: { payments: { select: { amount: true, direction: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((a) => {
    const balance = a.payments.reduce(
      (s, p) => s + (p.direction === "EINGANG" ? Number(p.amount) : -Number(p.amount)),
      0,
    );
    return { id: a.id, name: a.name, type: a.type, iban: a.iban, balance: Math.round(balance * 100) / 100 };
  });
}

export async function listCharges(tenantId: string) {
  const rows = await prisma.charge.findMany({
    where: { tenantId },
    include: { payments: { select: { amount: true } }, lease: { include: { unit: { select: { label: true } } } } },
    orderBy: { dueDate: "desc" },
  });
  return rows.map((c) => {
    const paid = c.payments.reduce((s, p) => s + Number(p.amount), 0);
    return {
      id: c.id,
      leaseId: c.leaseId,
      areaAllocationId: c.areaAllocationId,
      type: c.type,
      description: c.description,
      period: day(c.period),
      dueDate: day(c.dueDate),
      amount: num(c.amount),
      paid: Math.round(paid * 100) / 100,
      unit: c.lease?.unit.label ?? null,
    };
  });
}

export async function listPayments(tenantId: string) {
  const rows = await prisma.payment.findMany({
    where: { tenantId },
    include: {
      account: { select: { name: true } },
      costEntry: { select: { id: true, amount: true } },
      costBookings: { select: { id: true, costEntryId: true, amount: true } },
      measureCosts: { select: { id: true, measureId: true, amount: true } },
      partnerEntry: { select: { id: true, partnerId: true, type: true, amount: true } },
      documents: { select: { id: true } },
    },
    orderBy: { date: "desc" },
  });
  return rows.map((p) => ({
    id: p.id,
    date: day(p.date),
    amount: num(p.amount),
    direction: p.direction,
    reference: p.reference,
    chargeId: p.chargeId,
    accountId: p.accountId,
    account: p.account?.name ?? null,
    counterparty: p.counterparty,
    counterpartyIban: p.counterpartyIban,
    externalId: p.externalId,
    note: p.note,
    // Teilbetrag einer aufgeteilten Zahlung (#106, #131)
    splitFromId: p.splitFromId,
    // woran der Umsatz hängt; nur was vorhanden ist
    ...(p.costEntry ? { costEntry: plain(p.costEntry) } : {}),
    ...(p.costBookings.length ? { costBookings: plain(p.costBookings) } : {}),
    ...(p.measureCosts.length ? { measureCosts: plain(p.measureCosts) } : {}),
    ...(p.partnerEntry ? { partnerEntry: plain(p.partnerEntry) } : {}),
    ...(p.documents.length ? { documentIds: p.documents.map((d) => d.id) } : {}),
  }));
}

/** q (#157): Suche in Name und Textinhalt (auch nach Texterkennung), Treffer mit Textausschnitt. */
export async function listDocuments(tenantId: string, f: { q?: string } = {}) {
  const q = f.q?.trim();
  const like = { contains: q, mode: "insensitive" as const };
  const rows = await prisma.document.findMany({
    where: { tenantId, ...(q ? { OR: [{ name: like }, { content: like }] } : {}) },
    include: propSel,
    omit: { content: !q },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    category: d.category,
    mime: d.mime,
    size: d.size,
    eInvoice: d.eInvoice,
    invoiceNo: d.invoiceNo,
    invoiceTotal: num(d.invoiceTotal),
    invoiceCurrency: d.invoiceCurrency,
    propertyId: d.propertyId,
    property: d.property?.name ?? null,
    unitId: d.unitId,
    createdAt: day(d.createdAt),
    ...(q ? { snippet: contentSnippet((d as { content?: string | null }).content, q) } : {}),
  }));
}

export async function listMeetings(tenantId: string) {
  const rows = await prisma.meeting.findMany({
    where: { tenantId },
    include: { ...propSel, _count: { select: { agendaItems: true, resolutions: true } } },
    orderBy: { date: "desc" },
  });
  return rows.map((m) => ({
    id: m.id,
    title: m.title,
    date: day(m.date),
    status: m.status,
    location: m.location,
    property: m.property.name,
    agendaItems: m._count.agendaItems,
    resolutions: m._count.resolutions,
  }));
}

export async function listResolutions(tenantId: string) {
  const rows = await prisma.resolution.findMany({
    where: { tenantId },
    include: { ...propSel, subcommunity: { select: { name: true } } },
    orderBy: [{ propertyId: "asc" }, { number: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    title: r.title,
    text: r.text,
    date: day(r.date),
    result: r.result,
    votes: { yes: r.votesYes, no: r.votesNo, abstain: r.votesAbstain },
    property: r.property.name,
    subcommunity: r.subcommunity?.name ?? null,
  }));
}

export async function listEconomicPlans(tenantId: string) {
  const rows = await prisma.economicPlan.findMany({
    where: { tenantId },
    include: propSel,
    orderBy: [{ year: "desc" }],
  });
  return rows.map((e) => ({
    id: e.id,
    property: e.property.name,
    year: e.year,
    totalAmount: num(e.totalAmount),
    monthly: Math.round((Number(e.totalAmount) / 12) * 100) / 100,
    note: e.note,
  }));
}

export async function listReserves(tenantId: string) {
  const rows = await prisma.reserve.findMany({
    where: { tenantId },
    include: { ...propSel, subcommunity: { select: { name: true } }, transactions: { select: { amount: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    property: r.property.name,
    subcommunity: r.subcommunity?.name ?? null,
    balance: Math.round(r.transactions.reduce((s, t) => s + Number(t.amount), 0) * 100) / 100,
  }));
}

export async function listAppointments(tenantId: string) {
  const rows = await prisma.appointment.findMany({
    where: { tenantId },
    include: { ...propSel, persons: { select: { id: true } }, documents: { select: { id: true } } },
    orderBy: { start: "asc" },
  });
  return rows.map((a) => ({
    id: a.id,
    title: a.title,
    type: a.type,
    start: a.start.toISOString(),
    end: a.end ? a.end.toISOString() : null,
    location: a.location,
    property: a.property?.name ?? null,
    personIds: a.persons.map((x) => x.id),
    documentIds: a.documents.map((x) => x.id),
  }));
}

export async function listTasks(tenantId: string) {
  const rows = await prisma.task.findMany({ where: { tenantId }, orderBy: [{ done: "asc" }, { dueDate: "asc" }] });
  return rows.map((t) => ({ id: t.id, title: t.title, dueDate: day(t.dueDate), done: t.done }));
}

export async function listContractors(tenantId: string) {
  const rows = await prisma.contractor.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    trade: c.trade,
    email: c.email,
    phone: c.phone,
    address: c.address,
    website: c.website,
    bankName: c.bankName,
    note: c.note,
  }));
}

export async function listMaintenanceContracts(tenantId: string) {
  const rows = await prisma.maintenanceContract.findMany({
    where: { tenantId },
    include: { ...propSel, contractor: { select: { name: true } } },
    orderBy: { nextDue: "asc" },
  });
  return rows.map((m) => ({
    id: m.id,
    title: m.title,
    intervalMonths: m.intervalMonths,
    nextDue: day(m.nextDue),
    property: m.property.name,
    contractor: m.contractor?.name ?? null,
  }));
}

export async function listInsurances(tenantId: string) {
  const rows = await prisma.insurance.findMany({ where: { tenantId }, include: propSel, orderBy: { createdAt: "asc" } });
  return rows.map((i) => ({
    id: i.id,
    type: i.type,
    insurer: i.insurer,
    policyNo: i.policyNo,
    premium: num(i.premium),
    startDate: day(i.startDate),
    endDate: day(i.endDate),
    property: i.property.name,
  }));
}

export async function listPropertyTaxes(tenantId: string) {
  const rows = await prisma.propertyTax.findMany({ where: { tenantId }, include: propSel });
  return rows.map((p) => {
    const mess = p.messbetrag == null ? null : Number(p.messbetrag);
    const hebe = p.hebesatz == null ? null : Number(p.hebesatz);
    return {
      id: p.id,
      property: p.property.name,
      aktenzeichen: p.aktenzeichen,
      grundsteuerwert: num(p.grundsteuerwert),
      messbetrag: mess,
      hebesatz: hebe,
      jahresbetrag: mess != null && hebe != null ? Math.round(mess * (hebe / 100) * 100) / 100 : null,
    };
  });
}

export async function createTask(tenantId: string, data: { title: string; dueDate?: string }) {
  const created = await prisma.task.create({
    data: { tenantId, title: data.title, dueDate: data.dueDate ? new Date(data.dueDate) : null },
  });
  return { id: created.id, title: created.title };
}

/** Portfolio-Kennzahlen (für KI/MCP-Überblick). */
export async function portfolioSummary(tenantId: string) {
  const now = new Date();
  const [propertyCount, units, leases, charges, openTickets] = await Promise.all([
    prisma.property.count({ where: { tenantId } }),
    prisma.unit.findMany({ where: { tenantId, excludeFromOccupancy: false }, select: { leases: { select: { startDate: true, endDate: true } } } }),
    prisma.lease.findMany({
      where: { tenantId, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] },
      include: { components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } } },
    }),
    prisma.charge.findMany({ where: { tenantId }, include: { payments: { select: { amount: true } } } }),
    prisma.ticket.count({ where: { tenantId, status: { not: "ERLEDIGT" } } }),
  ]);
  const occupied = units.filter((u) =>
    u.leases.some((l) => l.startDate <= now && (!l.endDate || l.endDate >= now)),
  ).length;
  const monthlyRent = leases.reduce(
    (a, l) => a + Number(l.rentCold) + recurringComponentAmountAt(l.components, now),
    0,
  );
  const totalOpen = charges.reduce((a, c) => {
    const open = Number(c.amount) - c.payments.reduce((s, p) => s + Number(p.amount), 0);
    return a + Math.max(0, open);
  }, 0);
  return {
    properties: propertyCount,
    units: units.length,
    occupied,
    vacant: units.length - occupied,
    monthlyRent: Math.round(monthlyRent * 100) / 100,
    openItemsTotal: Math.round(totalOpen * 100) / 100,
    openTickets,
  };
}

/** Maßnahmen der Haus-/Wohnungsakte mit Kosten und Verlauf; optional nach Objekt oder Einheit. */
export async function listMeasures(tenantId: string, f: { propertyId?: string; unitId?: string } = {}) {
  const rows = await prisma.unitMeasure.findMany({
    where: { tenantId, ...(f.propertyId ? { propertyId: f.propertyId } : {}), ...(f.unitId ? { unitId: f.unitId } : {}) },
    include: {
      property: { select: { name: true } },
      unit: { select: { label: true } },
      contractor: { select: { name: true } },
      costs: { orderBy: { date: "asc" } },
      comments: { orderBy: { date: "asc" } },
    },
    orderBy: { startDate: "desc" },
  });
  return rows.map((m) => ({
    id: m.id,
    propertyId: m.propertyId,
    property: m.property.name,
    unitId: m.unitId,
    unit: m.unit?.label ?? null, // null = am Haus
    title: m.title,
    kind: m.kind,
    component: m.component,
    startDate: day(m.startDate),
    endDate: day(m.endDate),
    contractorId: m.contractorId,
    contractor: m.contractor?.name ?? null,
    ticketId: m.ticketId,
    tax: m.tax,
    spreadYears: m.spreadYears,
    modernization: m.modernization,
    note: m.note,
    total: Math.round(m.costs.reduce((s, c) => s + Number(c.amount), 0) * 100) / 100,
    costs: m.costs.map((c) => ({ id: c.id, date: day(c.date), amount: num(c.amount), note: c.note, paymentId: c.paymentId })),
    comments: m.comments.map((c) => ({ id: c.id, date: day(c.date), text: c.text, author: c.authorName })),
  }));
}

/** Verträge mit Versorgern und Dienstleistern; Zahlungen = zugeordnete Bankumsätze (contractId). */
export async function listContracts(tenantId: string) {
  const rows = await prisma.contract.findMany({
    where: { tenantId },
    include: { property: { select: { name: true } }, contractor: { select: { name: true } } },
    orderBy: { name: "asc" },
  });
  const stats = await prisma.payment.groupBy({
    by: ["contractId"],
    where: { tenantId, contractId: { in: rows.map((c) => c.id) } },
    _count: { _all: true },
    _max: { date: true },
  });
  const by = new Map(stats.map((s) => [s.contractId, s]));
  return rows.map((c) => ({
    id: c.id,
    kind: c.kind,
    name: c.name,
    propertyId: c.propertyId,
    property: c.property?.name ?? null,
    contractorId: c.contractorId,
    contractor: c.contractor?.name ?? null,
    customerNo: c.customerNo,
    contractNo: c.contractNo,
    iban: c.iban,
    amount: c.amount == null ? null : num(c.amount),
    interval: c.interval,
    startDate: c.startDate ? day(c.startDate) : null,
    endDate: c.endDate ? day(c.endDate) : null,
    noticeMonths: c.noticeMonths,
    accountChoice: c.accountChoice,
    note: c.note,
    active: c.active,
    payments: by.get(c.id)?._count._all ?? 0,
    lastPayment: by.get(c.id)?._max.date ? day(by.get(c.id)!._max.date!) : null,
  }));
}
