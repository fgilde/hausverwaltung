import type { ApiPrincipal } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { ApiWriteError } from "@/lib/api-error";
import { delegateOf, enumValues, HIDDEN, isBlocked, kebab, modelOf, plain, readableModels, relationsOf, roleMayRead, scalarsOf, tenantWhere, type Field } from "@/lib/api-model";
import * as lists from "@/lib/api-data";

// Lesen für REST und MCP: jede Tabelle des Datenmodells mit Filtern, Sortierung und Seiten, dazu die
// aufbereiteten Listen (Namen, Salden, Verlauf) mit denselben Filtern. Immer auf den Mandanten begrenzt.

type Args = Record<string, unknown>;
type Where = Record<string, unknown>;
type Row = Record<string, unknown>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

/** Kurznamen der Schreib-Entitäten, wo sie vom Tabellennamen abweichen. */
const ALIASES: Record<string, string> = {
  reading: "MeterReading", occupancy: "LeaseOccupancy", component: "RentComponent", adjustment: "RentAdjustment", mandate: "SepaMandate",
  cost: "CostEntry", agenda: "AgendaItem", measure: "UnitMeasure", maintenance: "MaintenanceContract", acquisition: "PropertyAcquisition",
  "custom-field": "CustomFieldDef", partner: "PropertyPartner", obligation: "WegOwnerObligation", resident: "LeaseResident", email: "EmailMessage",
  dunning: "DunningNotice", protocol: "HandoverProtocol", settings: "Tenant",
};
const aliasOf = new Map(Object.entries(ALIASES).map(([a, m]) => [m, a]));
export const entityName = (model: string) => aliasOf.get(model) ?? kebab(model);
export const READ_ENTITIES = readableModels().map(entityName).sort();

function modelFor(p: ApiPrincipal, entity: string): string {
  const key = kebab(String(entity ?? "").trim());
  const model = ALIASES[key] ?? readableModels().find((m) => kebab(m) === key);
  if (!model || isBlocked(model)) throw new ApiWriteError(`Unbekannte Entität: ${entity}. Lesbar: ${READ_ENTITIES.join(", ")}`, 404);
  if (!roleMayRead(model, p.role)) throw new ApiWriteError(`Keine Leseberechtigung für ${entity}`, 403);
  return model;
}

/** Zeitraumfeld je Tabelle für die Kurzfilter from/to; sonst das Anlagedatum. */
const DATE_FIELD: Record<string, string> = {
  Payment: "date", Charge: "dueDate", Task: "dueDate", Appointment: "start", Lease: "startDate", Meeting: "date", Resolution: "date", MeterReading: "date",
  UnitMeasure: "startDate", MeasureCost: "date", CostBooking: "date", PartnerEntry: "date", ReserveTransaction: "date", InboundEmail: "receivedAt",
  MaintenanceContract: "nextDue", DunningNotice: "date", RentAdjustment: "effectiveDate", WegOwnerObligation: "dueDate", HandoverProtocol: "date", LetterStatusEvent: "at",
};

/** Kurzfilter über Beziehungen, wo die Tabelle das Feld nicht selbst hat; mehrere Wege = einer genügt. */
const UNIT = "unit.building.propertyId";
export const SCOPES: Record<string, Record<string, string[]>> = {
  Unit: { propertyId: ["building.propertyId"], leaseId: ["leases.id"], personId: ["leases.renters.personId", "owners.personId"], unitId: ["id"] },
  Lease: { propertyId: [UNIT], personId: ["renters.personId"], leaseId: ["id"] },
  Person: { propertyId: ["renters.lease.unit.building.propertyId", "owners.unit.building.propertyId", "partnerships.propertyId"], unitId: ["renters.lease.unitId", "owners.unitId"], leaseId: ["renters.leaseId", "residentOf.leaseId"], personId: ["id"] },
  Property: { propertyId: ["id"] },
  Owner: { propertyId: [UNIT] },
  Meter: { propertyId: ["propertyId", UNIT] },
  MeterReading: { propertyId: ["meter.propertyId", "meter.unit.building.propertyId"], unitId: ["meter.unitId"] },
  Charge: { propertyId: ["lease.unit.building.propertyId", "areaAllocation.propertyId"], unitId: ["lease.unitId"], personId: ["lease.renters.personId"] },
  Payment: {
    propertyId: ["charge.lease.unit.building.propertyId", "costEntry.propertyId", "costBookings.costEntry.propertyId", "measureCosts.measure.propertyId", "partnerEntry.partner.propertyId", "contract.propertyId", "splits.charge.lease.unit.building.propertyId"],
    unitId: ["charge.lease.unitId", "splits.charge.lease.unitId", "measureCosts.measure.unitId"],
    leaseId: ["charge.leaseId", "splits.charge.leaseId"], personId: ["charge.lease.renters.personId", "splits.charge.lease.renters.personId", "partnerEntry.partner.personId"],
  },
  Document: { propertyId: ["propertyId", UNIT] },
  Ticket: { propertyId: ["propertyId", UNIT] },
  Task: { propertyId: ["change.unit.building.propertyId"], unitId: ["change.unitId"], leaseId: ["change.oldLeaseId", "change.newLeaseId"] },
  CostEntry: { unitId: ["unitShares.unitId"] },
  CostBooking: { propertyId: ["costEntry.propertyId"] },
  MeasureCost: { propertyId: ["measure.propertyId"], unitId: ["measure.unitId"] },
  MeasureComment: { propertyId: ["measure.propertyId"], unitId: ["measure.unitId"] },
  PartnerEntry: { propertyId: ["partner.propertyId"], personId: ["partner.personId"] },
  ReserveTransaction: { propertyId: ["reserve.propertyId"] },
  AgendaItem: { propertyId: ["meeting.propertyId"] },
  Renter: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  RentComponent: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  RentAdjustment: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  RentReduction: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  LeaseOccupancy: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  LeaseResident: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  Deposit: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  DepositDeduction: { propertyId: ["deposit.lease.unit.building.propertyId"], leaseId: ["deposit.leaseId"] },
  DunningNotice: { propertyId: ["charge.lease.unit.building.propertyId"], unitId: ["charge.lease.unitId"], leaseId: ["charge.leaseId"] },
  TenantChange: { propertyId: [UNIT], leaseId: ["oldLeaseId", "newLeaseId"] },
  HandoverProtocol: { propertyId: ["lease.unit.building.propertyId"], unitId: ["lease.unitId"] },
  StatementRunLine: { propertyId: ["run.propertyId"] },
  AllocationKeyValue: { propertyId: ["key.propertyId"] },
  ExpenseRulePart: { propertyId: ["rule.propertyId"] },
  TicketUpdate: { propertyId: ["ticket.propertyId"], unitId: ["ticket.unitId"] },
};
const SHORT = ["propertyId", "unitId", "leaseId", "personId", "accountId", "contractId", "status"] as const;

const bad = (field: string, msg: string) => new ApiWriteError(`${field}: ${msg}`, 400);
const nextDay = (d: Date) => new Date(d.getTime() + 86_400_000);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function dateOf(name: string, v: unknown): Date {
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw bad(name, "Datum JJJJ-MM-TT erwartet");
  return d;
}

function scalarValue(f: Field, name: string, v: unknown): unknown {
  if (f.kind === "enum") {
    const allowed = enumValues(f.type) ?? [];
    if (!allowed.includes(String(v))) throw bad(name, `eines von ${allowed.join(", ")}`);
    return String(v);
  }
  switch (f.type) {
    case "Boolean":
      if (v === true || v === "true") return true;
      if (v === false || v === "false") return false;
      throw bad(name, "true oder false erwartet");
    case "Int": case "Float": case "Decimal": {
      const n = typeof v === "number" ? v : Number(String(v).trim() || NaN);
      if (!Number.isFinite(n) || (f.type === "Int" && !Number.isInteger(n))) throw bad(name, "Zahl erwartet");
      return n;
    }
    case "DateTime": return dateOf(name, v);
    case "Json": throw bad(name, "JSON-Felder lassen sich nicht filtern");
    default: return String(v);
  }
}

/** Bedingung eines Feldes: Wert, Liste, null, {from,to}, {contains}, {not}. */
function condition(f: Field, name: string, v: unknown): unknown {
  if (v === null || v === "null") {
    if (f.isRequired || f.isList) throw bad(name, "ist nie leer");
    return null;
  }
  if (f.isList) return { has: scalarValue(f, name, v) };
  if (Array.isArray(v)) {
    if (f.type === "DateTime") throw bad(name, "Zeitraum als {from, to} angeben");
    return { in: v.map((x) => scalarValue(f, name, x)) };
  }
  if (typeof v === "object") {
    const o = v as Args;
    const extra = Object.keys(o).filter((k) => !["from", "to", "contains", "not"].includes(k));
    if (extra.length || !Object.keys(o).length) throw bad(name, "erlaubt sind Wert, Liste, null, {from, to}, {contains}, {not}");
    const out: Where = {};
    if (o.contains != null) {
      if (f.type !== "String" || f.kind === "enum") throw bad(name, "contains nur bei Text");
      Object.assign(out, { contains: String(o.contains), mode: "insensitive" });
    }
    if (o.from != null || o.to != null) {
      if (!["Int", "Float", "Decimal", "DateTime"].includes(f.type)) throw bad(name, "from/to nur bei Zahl oder Datum");
      if (o.from != null) out.gte = scalarValue(f, name, o.from);
      if (o.to != null) {
        const to = scalarValue(f, name, o.to);
        if (to instanceof Date && DAY.test(String(o.to))) out.lt = nextDay(to);
        else out.lte = to;
      }
    }
    if ("not" in o) out.not = o.not === null || o.not === "null" ? null : scalarValue(f, name, o.not);
    return out;
  }
  const value = scalarValue(f, name, v);
  return value instanceof Date && DAY.test(String(v)) ? { gte: value, lt: nextDay(value) } : value;
}

/** Bedingung an einem Feld oder über Beziehungen (`lease.unit.label`). */
function pathWhere(role: string, model: string, path: string, v: unknown): Where {
  const [head, ...rest] = path.split(".");
  if (!rest.length) {
    const f = scalarsOf(model, true).find((x) => x.name === head);
    if (!f) throw bad(path, `unbekanntes Feld. Möglich: ${scalarsOf(model, true).map((x) => x.name).join(", ")}`);
    return { [head]: condition(f, head, v) };
  }
  const rel = relationsOf(model).find((x) => x.name === head);
  if (!rel || !roleMayRead(rel.type, role)) throw bad(path, `unbekannte Beziehung ${head}. Möglich: ${relationsOf(model).filter((x) => roleMayRead(x.type, role)).map((x) => x.name).join(", ")}`);
  const inner = pathWhere(role, rel.type, rest.join("."), v);
  return { [head]: rel.isList ? { some: inner } : { is: inner } };
}

function shortWhere(role: string, model: string, key: string, v: unknown): Where {
  const paths = SCOPES[model]?.[key] ?? (scalarsOf(model).some((f) => f.name === key) ? [key] : null);
  if (!paths) throw bad(key, `Filter gibt es bei ${entityName(model)} nicht`);
  return paths.length === 1 ? pathWhere(role, model, paths[0], v) : { OR: paths.map((x) => pathWhere(role, model, x, v)) };
}

const given = (v: unknown) => v !== undefined && v !== "" && v !== null;

function filterOf(a: Args): Args {
  let f = a.filter;
  if (typeof f === "string" && f.trim()) {
    try { f = JSON.parse(f); } catch { throw bad("filter", "gültiges JSON-Objekt erwartet"); }
  }
  if (!given(f)) return {};
  if (typeof f !== "object" || Array.isArray(f)) throw bad("filter", "Objekt {Feld: Bedingung} erwartet");
  return f as Args;
}

/** Bedingungen aus filter, Kurzfiltern und from/to; immer mit dem Mandanten verknüpft. */
export function buildWhere(p: Pick<ApiPrincipal, "tenantId" | "role">, model: string, a: Args): Where {
  const and: Where[] = [tenantWhere(model, p.tenantId)];
  for (const [k, v] of Object.entries(filterOf(a))) and.push(pathWhere(p.role, model, k, v));
  for (const k of SHORT) if (given(a[k])) and.push(shortWhere(p.role, model, k, a[k]));
  if (given(a.from) || given(a.to)) {
    const field = DATE_FIELD[model] ?? (modelOf(model)?.fields.some((f) => f.name === "createdAt") ? "createdAt" : null);
    if (!field) throw bad("from", `${entityName(model)} hat kein Datum`);
    and.push(pathWhere(p.role, model, field, { ...(given(a.from) ? { from: a.from } : {}), ...(given(a.to) ? { to: a.to } : {}) }));
  }
  return { AND: and };
}

function searchWhere(model: string, q: string): Where {
  const text = scalarsOf(model, true).filter((f) => f.kind === "scalar" && f.type === "String" && !f.isList && !/(^id|Id)$/.test(f.name));
  if (!text.length) throw bad("q", `${entityName(model)} hat keine Textfelder`);
  return { OR: text.map((f) => ({ [f.name]: { contains: q, mode: "insensitive" } })) };
}

const intArg = (a: Args, k: string, min: number, max: number): number | undefined => {
  if (!given(a[k])) return undefined;
  const n = Number(a[k]);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(k, `ganze Zahl ${min} bis ${max}`);
  return n;
};
const listArg = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : given(v) ? String(v).split(",") : []).map((x) => x.trim()).filter(Boolean);

function orderOf(model: string, sort: unknown): Where[] {
  const known = scalarsOf(model).filter((f) => f.type !== "Json" && !f.isList).map((f) => f.name);
  const out: Where[] = listArg(sort).map((s) => {
    const field = s.replace(/^-/, "");
    if (!known.includes(field)) throw bad("sort", `${field} unbekannt. Möglich: ${known.join(", ")}`);
    return { [field]: s.startsWith("-") ? "desc" : "asc" };
  });
  if (!out.length) {
    const d = DATE_FIELD[model] ?? (known.includes("createdAt") ? "createdAt" : null);
    if (d) out.push({ [d]: "desc" });
  }
  return out.some((o) => "id" in o) || !known.includes("id") ? out : [...out, { id: "asc" }];
}

const selectOf = (model: string, heavy = false): Where => Object.fromEntries(scalarsOf(model, heavy).map((f) => [f.name, true]));

/** Beziehungen eine Ebene mitlesen (Listen höchstens 200 Einträge). */
function includeOf(role: string, model: string, include: unknown): Where {
  const known = relationsOf(model).filter((r) => roleMayRead(r.type, role));
  return Object.fromEntries(listArg(include).map((name) => {
    const r = known.find((x) => x.name === name);
    if (!r) throw bad("include", `${name} unbekannt. Möglich: ${known.map((x) => x.name).join(", ")}`);
    return [name, { select: selectOf(r.type), ...(r.isList ? { take: 200 } : {}) }];
  }));
}

export const LIST_PARAMS = ["filter", "q", "fields", "sort", "limit", "offset", "from", "to", ...SHORT];
function onlyKnown(a: Args, allowed: string[]) {
  const extra = Object.keys(a).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ApiWriteError(`Unbekannte Parameter: ${extra.join(", ")}. Möglich: ${allowed.join(", ")}`, 400);
}

/** Allgemeine Liste einer Tabelle. */
export async function listRecords(p: ApiPrincipal, entity: string, a: Args = {}) {
  onlyKnown(a, [...LIST_PARAMS, "include"]);
  const model = modelFor(p, entity);
  const where = buildWhere(p, model, a);
  if (model === "Notification") (where.AND as Where[]).push({ userId: p.userId }); // nur die eigenen
  if (given(a.q)) (where.AND as Where[]).push(searchWhere(model, String(a.q).trim()));
  const limit = intArg(a, "limit", 1, 1000) ?? 100, offset = intArg(a, "offset", 0, 1e9) ?? 0;
  const fields = listArg(a.fields), names = scalarsOf(model).map((f) => f.name);
  const unknown = fields.filter((f) => !names.includes(f));
  if (unknown.length) throw bad("fields", `${unknown.join(", ")} unbekannt. Möglich: ${names.join(", ")}`);
  const select = { ...(fields.length ? { ...(names.includes("id") ? { id: true } : {}), ...Object.fromEntries(fields.map((f) => [f, true])) } : selectOf(model)), ...includeOf(p.role, model, a.include) };
  const d = db[delegateOf(model)];
  const [total, rows] = await Promise.all([d.count({ where }), d.findMany({ where, select, orderBy: orderOf(model, a.sort), take: limit, skip: offset })]);
  return { entity: entityName(model), total, offset, limit, rows: (rows as Row[]).map((r) => plain(r) as Row) };
}

/** Einzelner Datensatz mit allen Feldern, Beziehungen auf Wunsch. */
export async function getRecord(p: ApiPrincipal, entity: string, id: string, include?: unknown) {
  const model = modelFor(p, entity);
  const own = model === "Notification" ? { userId: p.userId } : {};
  // Einstellungen gibt es je Mandant genau einmal: ohne id
  const where = { AND: [tenantWhere(model, p.tenantId), own, ...(model === "Tenant" && !id ? [] : [{ id: String(id ?? "") }])] };
  const secrets = model === "Tenant" ? Object.fromEntries((HIDDEN.Tenant ?? []).map((k) => [k, true])) : {};
  const row = await db[delegateOf(model)].findFirst({ where, select: { ...selectOf(model, true), ...secrets, ...includeOf(p.role, model, include) } }) as Row | null;
  if (!row) throw new ApiWriteError("Nicht gefunden", 404);
  for (const k of Object.keys(secrets)) { row[`${k}Set`] = !!row[k]; delete row[k]; }
  return plain(row) as Row;
}

// ---------- Aufbereitete Listen (list_payments, /api/v1/payments …) ----------

type ListDef = { model: string; extra?: string[]; pageBy?: string; run: (t: string, a: Args) => Promise<unknown[]> };
const s = (v: unknown) => (given(v) ? String(v) : undefined);
export const LISTS: Record<string, ListDef> = {
  properties: { model: "Property", run: (t) => lists.listProperties(t) },
  units: { model: "Unit", run: (t) => lists.listUnits(t) },
  persons: { model: "Person", extra: ["phone", "email"], run: (t, a) => lists.listPersons(t, { phone: s(a.phone), email: s(a.email) }) },
  leases: { model: "Lease", run: (t) => lists.listLeases(t) },
  tickets: { model: "Ticket", run: (t) => lists.listTickets(t) },
  "open-items": { model: "Charge", run: (t) => lists.listOpenItems(t) },
  owners: { model: "Owner", run: (t) => lists.listOwners(t) },
  meters: { model: "Meter", // limit zählt hier wie bisher Ablesungen je Zähler, Seiten über pageSize
  extra: ["meterId", "since", "until", "pageSize"], pageBy: "pageSize", run: (t, a) => lists.listMeters(t, { meterId: s(a.meterId), since: s(a.since), until: s(a.until), limit: Number(a.limit) || undefined }) },
  costs: { model: "CostEntry", extra: ["year"], run: (t, a) => lists.listCosts(t, { year: Number(a.year) || undefined }) },
  "cost-bookings": { model: "CostBooking", extra: ["costId"], run: (t, a) => lists.listCostBookings(t, s(a.costId)) },
  "cost-accounts": { model: "CostAccount", run: (t) => lists.listCostAccounts(t) },
  accounts: { model: "Account", run: (t) => lists.listAccounts(t) },
  charges: { model: "Charge", run: (t) => lists.listCharges(t) },
  payments: { model: "Payment", run: (t) => lists.listPayments(t) },
  documents: { model: "Document", run: (t, a) => lists.listDocuments(t, { q: s(a.q) }) },
  meetings: { model: "Meeting", run: (t) => lists.listMeetings(t) },
  resolutions: { model: "Resolution", run: (t) => lists.listResolutions(t) },
  "economic-plans": { model: "EconomicPlan", run: (t) => lists.listEconomicPlans(t) },
  reserves: { model: "Reserve", run: (t) => lists.listReserves(t) },
  appointments: { model: "Appointment", run: (t) => lists.listAppointments(t) },
  measures: { model: "UnitMeasure", run: (t) => lists.listMeasures(t) },
  tasks: { model: "Task", run: (t) => lists.listTasks(t) },
  contractors: { model: "Contractor", run: (t) => lists.listContractors(t) },
  "maintenance-contracts": { model: "MaintenanceContract", run: (t) => lists.listMaintenanceContracts(t) },
  contracts: { model: "Contract", run: (t) => lists.listContracts(t) },
  insurances: { model: "Insurance", run: (t) => lists.listInsurances(t) },
  "property-taxes": { model: "PropertyTax", run: (t) => lists.listPropertyTaxes(t) },
};
export const listParams = (name: string) => [...LIST_PARAMS, ...(LISTS[name]?.extra ?? [])];

const matches = (v: unknown, q: string): boolean =>
  v != null && (typeof v === "object" ? Object.values(v as Row).some((x) => matches(x, q)) : String(v).toLowerCase().includes(q));

const cmp = (x: unknown, y: unknown) =>
  x == null ? (y == null ? 0 : 1) : y == null ? -1 : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "de", { numeric: true });

/**
 * Aufbereitete Liste, ergänzt um die übrigen gefüllten Felder der Tabelle, gefiltert und in Seiten.
 * Ohne `limit` alles (REST) bzw. `standard` Zeilen (MCP); `total` = Treffer insgesamt.
 */
export async function readList(p: ApiPrincipal, name: string, a: Args = {}, standard?: number): Promise<{ rows: Row[]; total: number; offset: number }> {
  const def = LISTS[name];
  if (!def) throw new ApiWriteError(`Unbekannte Liste: ${name}`, 404);
  onlyKnown(a, listParams(name));
  const limit = intArg(a, def.pageBy ?? "limit", 1, 5000) ?? standard, offset = intArg(a, "offset", 0, 1e9) ?? 0;
  const where = buildWhere(p, def.model, a);
  const [base, extra] = await Promise.all([
    def.run(p.tenantId, a) as Promise<Row[]>,
    db[delegateOf(def.model)].findMany({ where, select: selectOf(def.model) }) as Promise<Row[]>,
  ]);
  const byId = new Map(extra.map((r) => [r.id, r]));
  let rows = base.flatMap((r) => {
    const more = byId.get(r.id);
    if (!more) return [];
    const add = Object.entries(plain(more) as Row).filter(([k, v]) => !(k in r) && v !== null && v !== "" && !(typeof v === "object" && !Object.keys(v as object).length));
    return [{ ...r, ...Object.fromEntries(add) }];
  });
  const q = name === "documents" ? "" : String(a.q ?? "").trim().toLowerCase(); // Dokumente suchen selbst, auch im Inhalt
  if (q) rows = rows.filter((r) => matches(r, q));
  const sort = listArg(a.sort);
  if (sort.length) {
    const known = new Set([...rows.flatMap((r) => Object.keys(r)), ...scalarsOf(def.model).map((f) => f.name)]);
    for (const x of sort) if (rows.length && !known.has(x.replace(/^-/, ""))) throw bad("sort", `${x.replace(/^-/, "")} unbekannt`);
    rows = [...rows].sort((x, y) => {
      for (const k of sort) {
        const f = k.replace(/^-/, ""), c = cmp(x[f], y[f]);
        if (c) return k.startsWith("-") ? -c : c;
      }
      return 0;
    });
  }
  const total = rows.length;
  rows = rows.slice(offset, limit ? offset + limit : undefined);
  const fields = listArg(a.fields);
  if (fields.length) {
    const known = new Set([...base.flatMap((r) => Object.keys(r)), ...scalarsOf(def.model).map((f) => f.name)]);
    const unknown = fields.filter((f) => !known.has(f));
    if (base.length && unknown.length) throw bad("fields", `${unknown.join(", ")} unbekannt. Möglich: ${[...known].join(", ")}`);
    rows = rows.map((r) => Object.fromEntries(["id", ...fields.filter((f) => f !== "id")].map((f) => [f, r[f] ?? null])));
  }
  return { rows, total, offset };
}

/** Beschreibung der lesbaren Tabellen: Felder, Beziehungen, Kurzfilter. */
export function describeReadable(p: Pick<ApiPrincipal, "role">) {
  return readableModels().filter((m) => roleMayRead(m, p.role)).map((m) => ({
    entity: entityName(m),
    fields: scalarsOf(m, true).map((f) => f.name),
    include: relationsOf(m).filter((r) => roleMayRead(r.type, p.role)).map((r) => r.name),
    filters: SHORT.filter((k) => SCOPES[m]?.[k] || scalarsOf(m).some((f) => f.name === k)),
    ...(DATE_FIELD[m] ? { dateField: DATE_FIELD[m] } : {}),
  })).sort((x, y) => x.entity.localeCompare(y.entity));
}
