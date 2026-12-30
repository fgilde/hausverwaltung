import type { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roleAllows, WRITE_ROLES, assignableRoles, canDeleteUser, type SessionUser } from "@/lib/rbac";
import type { ApiPrincipal } from "@/lib/api-auth";
import * as S from "@/lib/schemas";
import { deleteDocumentStorage } from "@/lib/document-file";
import { audit } from "@/lib/audit";
import { recordTicketUpdate, type TicketChange } from "@/lib/ticket-history";
import { editPayment, deletePayment } from "@/lib/payment-edit";
import { costShares } from "@/lib/cost-shares";
import { servicePeriodError } from "@/lib/billing-period";
import { syncCostAmount } from "@/lib/cost-booking-db";
import { dropStepsAfterEnd, endBeforeStart, END_BEFORE_START, overlappingLeases } from "@/lib/lease-end";
import { BUILDING_HAS_COSTS, buildingHasCosts, pauseUnitRules, unitLabelTaken } from "@/lib/scope-delete";
import { sanitizeMailHtml } from "@/server/mail-sanitize";
import { reductionError, type RentReductionLike } from "@/lib/rent-components";
import { BUILDING_NOT_FOUND, BUILDING_ONLY_PROPERTY_METER, buildingInProperty, costBuildingError } from "@/lib/building-scope";

// Generische, mandanten-gescopte Schreibschicht für REST-API + MCP.
// Nutzt dieselben zod-Schemas wie die Server Actions (Feld-Whitelist, Enums,
// Coercion) — JSON-Eingaben werden vorher zu Strings normalisiert, damit die
// FormData-orientierten Schemas greifen. Jede Relation-ID wird gegen den
// Mandanten geprüft (kein Fremdzugriff, keine Mass-Assignment).

export class ApiWriteError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

type Def = {
  model: string; // Prisma-Delegate (camelCase)
  create: z.ZodTypeAny;
  update?: z.ZodTypeAny; // fehlt → nicht aktualisierbar
  relations?: Record<string, string>; // Feld → Delegate für Tenant-Prüfung
  custom?: boolean; // Json-Feld `custom` erlaubt
  special?: "lease" | "resolution" | "agenda" | "user" | "document" | "ticket" | "payment" | "cost" | "subcommunity" | "costAccount" | "costBooking" | "rentReduction";
  upsertBy?: string[]; // Felder für Upsert-Where (statt create)
};

// Zuordnungen inkl. Vorgang (#99); PATCH löst mit null/"" eine Zuordnung
const DOCUMENT_RELATIONS = {
  propertyId: "property", unitId: "unit", personId: "person",
  leaseId: "lease", ticketId: "ticket", maintenanceContractId: "maintenanceContract", insuranceId: "insurance", costEntryId: "costEntry",
  noteId: "note",
};

/**
 * Teil-Update eines Dokuments (#86): nur gesendete Felder ändern sich, `null` oder `""`
 * löst eine Zuordnung. Die generische Normalisierung verwirft null, daher eigener Weg.
 */
export function documentPatch(body: Record<string, unknown>) {
  const data: Record<string, string | null> = {};
  if ("name" in body) {
    const name = String(body.name ?? "").trim();
    if (!name) throw new ApiWriteError("name: darf nicht leer sein", 400);
    data.name = name;
  }
  if ("category" in body) {
    const category = String(body.category ?? "");
    if (!(S.DOCUMENT_CATEGORIES as readonly string[]).includes(category))
      throw new ApiWriteError(`category: eines von ${S.DOCUMENT_CATEGORIES.join(", ")}`, 400);
    data.category = category;
  }
  for (const k of Object.keys(DOCUMENT_RELATIONS)) {
    if (k in body) data[k] = body[k] === null || body[k] === "" ? null : String(body[k]);
  }
  if (!Object.keys(data).length) throw new ApiWriteError(`Keine änderbaren Felder (name, category, ${Object.keys(DOCUMENT_RELATIONS).join(", ")})`, 400);
  return data;
}

export const actorOf = (p: ApiPrincipal): SessionUser => ({ id: p.userId, tenantId: p.tenantId, homeTenantId: p.tenantId, superAdmin: false, role: p.role, name: p.name });

// prisma[model] dynamisch. Prisma-Delegates sind camelCase des Modellnamens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

export const REGISTRY: Record<string, Def> = {
  property: { model: "property", create: S.propertySchema, update: S.propertySchema, relations: { landlordId: "person" }, custom: true },
  building: { model: "building", create: S.buildingSchema, update: S.buildingSchema, relations: { propertyId: "property" } },
  unit: { model: "unit", create: S.unitSchema, update: S.unitSchema, relations: { buildingId: "building" }, custom: true },
  // Zählernummer/Art und Ablesungen korrigieren (#139); Zählerwechsel über die Operation exchange_meter (#141)
  meter: { model: "meter", create: S.meterCreateSchema, update: S.meterUpdateSchema, relations: { unitId: "unit", propertyId: "property", buildingId: "building" } },
  reading: { model: "meterReading", create: S.readingSchema, update: S.readingSchema.omit({ meterId: true }), relations: { meterId: "meter" } },
  person: { model: "person", create: S.personSchema, update: S.personSchema, custom: true },
  owner: { model: "owner", create: S.ownerSchema, relations: { personId: "person", unitId: "unit" } },
  lease: {
    model: "lease",
    create: S.leaseCreateSchema,
    update: S.leaseUpdateSchema,
    relations: { unitId: "unit", personId: "person" },
    custom: true,
    special: "lease",
  },
  // Mitmieter (#118): weitere Person an einen bestehenden Vertrag, gleiche Person nur einmal
  renter: { model: "renter", create: S.renterSchema, relations: { leaseId: "lease", personId: "person" } },
  note: { model: "note", create: S.noteSchema, update: S.noteSchema, relations: { propertyId: "property", unitId: "unit", personId: "person", contractId: "contract", leaseId: "lease" } },
  occupancy: { model: "leaseOccupancy", create: S.occupancySchema, relations: { leaseId: "lease" }, upsertBy: ["leaseId", "validFrom"] },
  component: { model: "rentComponent", create: S.rentComponentSchema, relations: { leaseId: "lease" } },
  adjustment: { model: "rentAdjustment", create: S.rentAdjustmentSchema, relations: { leaseId: "lease" } },
  // Mietminderung (#265): erzeugte Sollstellungen werden nachgezogen, der Vertrag bleibt beim Ändern
  "rent-reduction": {
    model: "rentReduction", create: S.rentReductionSchema, update: S.rentReductionSchema.omit({ leaseId: true }),
    relations: { leaseId: "lease" }, special: "rentReduction",
  },
  deposit: { model: "deposit", create: S.depositSchema, relations: { leaseId: "lease", accountId: "account" }, upsertBy: ["leaseId"] },
  account: { model: "account", create: S.accountSchema, update: S.accountSchema },
  // Zeitraum, Fälligkeit, Betrag, Text ändern (#132); Zahlungen bleiben zugeordnet
  charge: { model: "charge", create: S.chargeSchema, update: S.chargeUpdateSchema, relations: { leaseId: "lease" } },
  // ändern nur Zuordnung, Notiz, Belege (#131); Teilbetrag über die Operation split_payment
  payment: { model: "payment", create: S.paymentSchema, update: S.paymentSchema, relations: { chargeId: "charge", accountId: "account" }, special: "payment" },
  mandate: { model: "sepaMandate", create: S.mandateSchema, relations: { personId: "person" } },
  // unitShares [{unitId, value}] für Schlüssel CUSTOM (#133)
  // accountId (#203): Konto aus dem Kontenplan, die Kostenart folgt dem Konto; null löst die Zuordnung
  cost: { model: "costEntry", create: S.costEntrySchema, update: S.costEntrySchema, relations: { propertyId: "property", subcommunityId: "subcommunity", buildingId: "building", accountId: "costAccount" }, special: "cost" },
  // Kontenplan (#202, #203): Nummer je Mandant eindeutig; geänderte Kostenart gilt für alle Positionen und Regeln des Kontos
  "cost-account": { model: "costAccount", create: S.costAccountSchema, update: S.costAccountSchema, special: "costAccount" },
  // Einzelbuchungen (#204): Betrag der Kostenposition = Summe; gleiche externalId legt nichts doppelt an
  "cost-booking": {
    model: "costBooking", create: S.costBookingSchema, update: S.costBookingSchema.omit({ costEntryId: true, externalId: true }),
    relations: { costEntryId: "costEntry", paymentId: "payment" }, special: "costBooking",
  },
  // Untergemeinschaft einer WEG (#134); Einheiten über die Operation assign_subcommunity_units
  subcommunity: { model: "subcommunity", create: S.subcommunitySchema, update: S.subcommunitySchema.pick({ name: true }), special: "subcommunity" },
  "economic-plan": { model: "economicPlan", create: S.economicPlanSchema, relations: { propertyId: "property" }, upsertBy: ["propertyId", "year"] },
  reserve: { model: "reserve", create: S.reserveSchema, relations: { propertyId: "property", subcommunityId: "subcommunity" } },
  "reserve-transaction": { model: "reserveTransaction", create: S.reserveTxSchema, relations: { reserveId: "reserve" } },
  meeting: { model: "meeting", create: S.meetingCreateSchema, update: S.meetingUpdateSchema, relations: { propertyId: "property" } },
  agenda: { model: "agendaItem", create: S.agendaSchema, relations: { meetingId: "meeting" }, special: "agenda" },
  resolution: { model: "resolution", create: S.resolutionSchema, relations: { propertyId: "property", meetingId: "meeting", subcommunityId: "subcommunity" }, special: "resolution" },
  appointment: { model: "appointment", create: S.appointmentSchema, update: S.appointmentSchema, relations: { propertyId: "property" } },
  task: { model: "task", create: S.taskSchema, update: S.taskSchema },
  contractor: { model: "contractor", create: S.contractorSchema, update: S.contractorSchema },
  ticket: {
    model: "ticket",
    create: S.ticketCreateSchema,
    update: S.ticketUpdateSchema,
    relations: { propertyId: "property", unitId: "unit", contractorId: "contractor" },
    special: "ticket",
  },
  maintenance: { model: "maintenanceContract", create: S.maintenanceSchema, update: S.maintenanceSchema, relations: { propertyId: "property", contractorId: "contractor" } },
  insurance: { model: "insurance", create: S.insuranceSchema, update: S.insuranceSchema, relations: { propertyId: "property" } },
  "property-tax": { model: "propertyTax", create: S.propertyTaxSchema, relations: { propertyId: "property" }, upsertBy: ["propertyId"] },
  "land-parcel": { model: "landParcel", create: S.landParcelSchema, update: S.landParcelSchema, relations: { propertyId: "property" } },
  "land-register-entry": { model: "landRegisterEntry", create: S.landRegisterEntrySchema, update: S.landRegisterEntrySchema, relations: { propertyId: "property", documentId: "document" } },
  acquisition: { model: "propertyAcquisition", create: S.acquisitionSchema, relations: { propertyId: "property", documentId: "document" }, upsertBy: ["propertyId"] },
  template: { model: "template", create: S.templateSchema, update: S.templateSchema },
  "custom-field": { model: "customFieldDef", create: S.customFieldDefSchema },
  user: { model: "user", create: S.userCreateSchema, special: "user" },
  // Anlegen nur über die Operation upload_document (ohne Datei kein Datensatz), hier umhängen + löschen (#86)
  document: { model: "document", create: S.documentEditSchema, update: S.documentEditSchema, relations: DOCUMENT_RELATIONS, special: "document" },
};

export const ENTITIES = Object.keys(REGISTRY);

function requireWrite(p: ApiPrincipal) {
  if (!roleAllows(p.role, WRITE_ROLES)) throw new ApiWriteError("Keine Schreibberechtigung", 403);
}

/** Felder, die ein Teil-Update mit null oder "" leert (normalize und die Schemas verwerfen beides sonst). */
export const NULLABLE: Record<string, string[]> = {
  property: ["totalArea", "buildYear", "afaBasis", "afaStart", "afaRate", "landlordId"],
  unit: ["rooms", "heatingArea", "mea", "wohnlage", "rentIndexAdjust", "rentIndexNote"],
  lease: ["endDate", "noticePeriodM", "paymentReference", "note"],
  person: ["salutation", "email", "phone", "note", "iban", "accountHolder", "address"],
  contractor: ["email", "phone", "address", "website", "bankName", "note"],
  insurance: ["policyNo", "startDate", "endDate", "note"],
  maintenance: ["contractorId", "note"],
  meeting: ["location", "protocol"],
  template: ["subject"],
  appointment: ["end", "location", "note"],
  task: ["dueDate"],
  ticket: ["description", "dueDate", "reminderDate", "propertyId", "unitId", "contractorId", "assigneeId"],
};
const isEmpty = (v: unknown) => v === null || (typeof v === "string" && !v.trim());
function clearFields(entity: string, body: Record<string, unknown> | undefined, data: Record<string, unknown>) {
  for (const k of NULLABLE[entity] ?? []) if (body && k in body && isEmpty(body[k])) data[k] = null;
}

/** Laufzeit prüfen: Ende nicht vor Beginn; Überschneidung in derselben Einheit nur mit allowOverlap. */
async function checkLeaseTerm(tenantId: string, l: { unitId: string; startDate: Date; endDate?: Date | null }, body: Record<string, unknown> | undefined, exceptId?: string) {
  if (endBeforeStart(l.startDate, l.endDate)) throw new ApiWriteError(`endDate: ${END_BEFORE_START}`, 400);
  if (body?.allowOverlap === true || body?.allowOverlap === "true") return;
  const hits = await overlappingLeases(tenantId, l.unitId, l.startDate, l.endDate, exceptId);
  if (hits.length) throw new ApiWriteError(`Überschneidet sich mit Mietvertrag ${hits.map((h) => h.id).join(", ")} derselben Einheit (mit allowOverlap: true trotzdem speichern)`, 409);
}

// JSON-Werte zu Strings, damit die FormData-orientierten Schemas greifen.
function normalize(body: Record<string, unknown>, custom: boolean) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body ?? {})) {
    if (v === null || v === undefined || k === "custom") continue;
    // Listen einfacher Werte (z. B. tags) bleiben Listen, sonst würde ["a"] zum Text '["a"]'
    if (Array.isArray(v) && v.every((x) => x === null || typeof x !== "object")) out[k] = v.filter((x) => x != null).map(String);
    // 512.125 als Zahl ist eindeutig; als Text sähe es wie ein Tausenderpunkt aus
    else out[k] = typeof v === "object" ? JSON.stringify(v) : typeof v === "number" ? String(v).replace(/(\.\d{3})$/, "$10") : String(v);
  }
  const customData = custom && body?.custom && typeof body.custom === "object" ? (body.custom as Record<string, unknown>) : undefined;
  return { out, customData };
}

async function checkRelations(tenantId: string, relations: Record<string, string> | undefined, data: Record<string, unknown>) {
  if (!relations) return;
  for (const [field, model] of Object.entries(relations)) {
    const id = data[field];
    if (!id) continue;
    const row = await db[model].findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!row) throw new ApiWriteError(`${field}: nicht gefunden`, 400);
  }
}

/** Schema mit lauter optionalen Feldern; Schemas mit Verfeinerungen bleiben vollständig. */
function partialOf(schema: z.ZodTypeAny): z.ZodTypeAny {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const s = schema as any;
    return typeof s.partial === "function" ? s.partial() : schema;
  } catch {
    return schema;
  }
}

function parse(schema: z.ZodTypeAny, input: Record<string, unknown>) {
  const r = schema.safeParse(input);
  if (!r.success) {
    const i = r.error.issues[0];
    // Standardtexte („erforderlich“) nennen das Feld nicht
    throw new ApiWriteError(i && S.GENERIC_MESSAGES.has(i.message) && i.path.length ? `${i.path.join(".")}: ${i.message}` : (i?.message ?? "Ungültige Eingabe"), 400);
  }
  for (const [k, v] of Object.entries(r.data as Record<string, unknown>)) {
    if (v instanceof Date && !(v.getUTCFullYear() >= 1000 && v.getUTCFullYear() <= 9999)) throw new ApiWriteError(`${k}: ungültiges Datum`, 400);
    if (typeof v === "string" && v.includes("\0")) throw new ApiWriteError(`${k}: unzulässiges Zeichen`, 400);
  }
  return r.data as Record<string, unknown>;
}

async function checkReading(tenantId: string, meterId: string, r: { date: Date; value: number }, body: Record<string, unknown> | undefined, exceptId?: string) {
  const { readingProblem } = await import("@/lib/reading-check");
  const problem = await readingProblem(tenantId, meterId, r.date, r.value, exceptId);
  if (!problem) return;
  if ("error" in problem) throw new ApiWriteError(problem.error, 409);
  if (String(body?.allowDecrease) !== "true") throw new ApiWriteError(`${problem.confirm} (mit allowDecrease: true trotzdem speichern)`, 409);
}

async function checkUnitLabel(tenantId: string, buildingId: string, label: string, body: Record<string, unknown> | undefined, exceptId?: string) {
  if (String(body?.allowDuplicate) === "true") return;
  if (await unitLabelTaken(tenantId, buildingId, label, exceptId)) throw new ApiWriteError(`label: „${label}“ gibt es in diesem Gebäude schon (mit allowDuplicate: true trotzdem speichern)`, 409);
}

/** Beginn und Ende je Tabelle; der Mietvertrag prüft seine Laufzeit selbst. */
const RANGES: Record<string, [string, string]> = {
  renter: ["moveIn", "moveOut"], rentComponent: ["effectiveDate", "endDate"], appointment: ["start", "end"], insurance: ["startDate", "endDate"],
};

function checkOrder(model: string, d: Record<string, unknown>) {
  const [a, b] = RANGES[model] ?? [];
  if (a && d[a] && d[b] && (d[b] as Date) < (d[a] as Date)) throw new ApiWriteError(`${b}: liegt vor ${a}`, 400);
}

/** Prüfungen vor dem Ändern, die den bisherigen Stand brauchen. */
async function checkBeforeUpdate(tenantId: string, def: Def, id: string, data: Record<string, unknown>, body: Record<string, unknown> | undefined) {
  const range = RANGES[def.model]?.some((k) => k in data);
  const reading = def.model === "meterReading" && (data.date || data.value != null);
  const unit = def.model === "unit" && (data.label || data.buildingId);
  if (!range && !reading && !unit) return;
  const cur = await db[def.model].findFirst({ where: { id, tenantId } });
  if (!cur) throw new ApiWriteError("Nicht gefunden", 404);
  if (range) checkOrder(def.model, { ...cur, ...data });
  if (reading) await checkReading(tenantId, cur.meterId, { date: cur.date, value: Number(cur.value), ...data }, body, id);
  if (unit) {
    const label = String(data.label ?? cur.label), buildingId = String(data.buildingId ?? cur.buildingId);
    if (label !== cur.label || buildingId !== cur.buildingId) await checkUnitLabel(tenantId, buildingId, label, body, id);
  }
}

export function listEntities() {
  return ENTITIES.map((entity) => {
    const def = REGISTRY[entity];
    // zod v4: öffentliches `.shape` ist ein Objekt der Feldnamen.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const shape = (def.create as any).shape ?? {};
    return {
      entity,
      // Dokumente entstehen nur per upload_document (#139: Anlegen und Ändern getrennt melden)
      creatable: def.special !== "document",
      updatable: !!def.update,
      writable: !!def.update || !!def.upsertBy,
      fields: Object.keys(shape),
      relations: def.relations ? Object.keys(def.relations) : [],
    };
  });
}

// HTML-Felder, die per dangerouslySetInnerHTML angezeigt werden: wie in der Oberfläche
// (server/actions/notes.ts, templates.ts) vor dem Speichern bereinigen.
const HTML_FIELDS: Record<string, string[]> = { note: ["body"], template: ["body"] };
function sanitizeHtmlFields(entity: string, data: Record<string, unknown>) {
  for (const k of HTML_FIELDS[entity] ?? []) if (typeof data[k] === "string") data[k] = sanitizeMailHtml(data[k]);
}

export async function apiCreate(p: ApiPrincipal, entity: string, body: Record<string, unknown>) {
  const def = REGISTRY[entity];
  if (!def) throw new ApiWriteError(`Unbekannte Entität: ${entity}`, 404);
  requireWrite(p);
  if (def.special === "document") throw new ApiWriteError("Dokumente über die Operation upload_document anlegen", 405);
  const { out, customData } = normalize(body, !!def.custom);
  if (def.special === "cost") await typeFromAccount(p.tenantId, out, true);
  const data = parse(def.create, out);
  sanitizeHtmlFields(entity, data);
  await checkRelations(p.tenantId, def.relations, data);
  const tenantId = p.tenantId;
  if (def.special === "costAccount") await accountNumberFree(tenantId, data.number as number | null);
  if (entity === "cost" || entity === "meter") await checkBuilding(tenantId, entity, data.propertyId as string | undefined, data);
  checkOrder(def.model, data);
  if (def.model === "meterReading") await checkReading(tenantId, String(data.meterId), data as { date: Date; value: number }, body);
  if (def.model === "unit") await checkUnitLabel(tenantId, String(data.buildingId), String(data.label), body);

  if (def.special === "user") {
    const bcrypt = (await import("bcryptjs")).default;
    const actor: SessionUser = { id: p.userId, tenantId, homeTenantId: tenantId, superAdmin: false, role: p.role, name: p.name };
    const { name, email, password, role, personId } = data as {
      name: string; email: string; password: string; role: SessionUser["role"]; personId?: string;
    };
    if (!assignableRoles(actor.role).includes(role)) throw new ApiWriteError("Für diese Rolle fehlt die Berechtigung", 403);
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new ApiWriteError("E-Mail bereits vergeben", 409);
    const created = await db.user.create({
      data: { tenantId, name, email, role, personId: personId ?? null, passwordHash: await bcrypt.hash(password, 10) },
    });
    return { id: created.id };
  }

  if (def.upsertBy) {
    const where = Object.fromEntries(def.upsertBy.map((k) => [k, data[k]]));
    const whereKey = def.upsertBy.length > 1 ? { [def.upsertBy.join("_")]: where } : where;
    const { ...updateData } = data;
    for (const k of def.upsertBy) delete updateData[k];
    const row = await db[def.model].upsert({
      where: whereKey,
      create: { ...data, tenantId, ...(customData ? { custom: customData } : {}) },
      update: updateData,
    });
    return { id: row.id };
  }

  if (def.special === "lease") {
    const { unitId, personId, ...rest } = data as { unitId: string; personId?: string } & Record<string, unknown>;
    // Mehrere Mieter wie im Web-Formular (#118): personIds zusätzlich zu personId, ohne Duplikate
    const extra = Array.isArray(body?.personIds) ? body.personIds.map(String) : [];
    const personIds = [...new Set([personId, ...extra].filter((v): v is string => !!v))];
    if (!personIds.length) throw new ApiWriteError("personId oder personIds erforderlich", 400);
    if (extra.length && (await db.person.count({ where: { id: { in: personIds }, tenantId } })) !== personIds.length)
      throw new ApiWriteError("personIds: nicht gefunden", 400);
    await checkLeaseTerm(tenantId, { unitId, startDate: rest.startDate as Date, endDate: rest.endDate as Date | undefined }, body);
    const row = await db.lease.create({
      data: {
        ...rest, tenantId, unitId, ...(customData ? { custom: customData } : {}),
        renters: { create: personIds.map((pid) => ({ tenantId, personId: pid })) },
      },
    });
    return { id: row.id };
  }

  if (def.special === "cost") {
    if (data.method === "KEY") throw new ApiWriteError(KEY_ONLY_UI, 400);
    const pe = servicePeriodError(data.serviceStart as Date | undefined, data.serviceEnd as Date | undefined);
    if (pe) throw new ApiWriteError(pe, 400);
    const s = await costShares(tenantId, String(data.propertyId), String(data.method), sharesOf(body));
    if ("error" in s) throw new ApiWriteError(s.error, 400);
    const row = await db.costEntry.create({ data: { ...data, tenantId, ...(s.shares.length ? { unitShares: { create: s.shares } } : {}) } });
    return { id: row.id };
  }

  if (def.special === "costBooking") {
    if (data.externalId) {
      const hit = await db.costBooking.findFirst({ where: { tenantId, externalId: data.externalId }, select: { id: true } });
      if (hit) return { id: hit.id, existing: true };
    }
    const row = await db.costBooking.create({ data: { ...data, tenantId } });
    await syncCostAmount(tenantId, String(data.costEntryId));
    return { id: row.id };
  }

  if (def.special === "rentReduction") {
    const err = reductionError(data);
    if (err) throw new ApiWriteError(err, 400);
    const leaseId = String(data.leaseId);
    const before = await reductionsOf(tenantId, leaseId);
    const row = await db.rentReduction.create({ data: { ...data, tenantId } });
    await syncReductions(tenantId, leaseId, before);
    return { id: row.id };
  }

  if (def.special === "subcommunity") {
    if (!(await db.property.findFirst({ where: { id: data.propertyId, tenantId, management: "WEG" }, select: { id: true } })))
      throw new ApiWriteError("propertyId: kein WEG-Objekt des Mandanten", 400);
    const row = await db.subcommunity.create({ data: { ...data, tenantId } });
    return { id: row.id };
  }

  if (def.special === "resolution") {
    const last = await db.resolution.findFirst({ where: { propertyId: data.propertyId, tenantId }, orderBy: { number: "desc" }, select: { number: true } });
    const row = await db.resolution.create({ data: { ...data, tenantId, number: (last?.number ?? 0) + 1 } });
    return { id: row.id };
  }

  if (def.special === "agenda") {
    const count = await db.agendaItem.count({ where: { meetingId: data.meetingId } });
    const row = await db.agendaItem.create({ data: { ...data, tenantId, position: count + 1 } });
    return { id: row.id };
  }

  if (def.model === "renter") {
    const hit = await db.renter.findFirst({ where: { tenantId, leaseId: data.leaseId, personId: data.personId }, select: { id: true } });
    if (hit) return { id: hit.id, existing: true };
  }

  // Wiederholbarer Import (#111): gleiche externalId → vorhandene Zahlung zurückgeben statt doppelt anlegen
  if (def.model === "payment" && data.externalId) {
    const hit = await db.payment.findFirst({ where: { tenantId, externalId: data.externalId }, select: { id: true } });
    if (hit) return { id: hit.id, existing: true };
  }

  const row = await db[def.model].create({ data: { ...data, tenantId, ...(customData ? { custom: customData } : {}) } });
  return { id: row.id };
}

export async function apiUpdate(p: ApiPrincipal, entity: string, id: string, body: Record<string, unknown>) {
  const def = REGISTRY[entity];
  if (!def) throw new ApiWriteError(`Unbekannte Entität: ${entity}`, 404);
  if (!def.update) throw new ApiWriteError(`${entity} ist nicht aktualisierbar`, 405);
  requireWrite(p);
  if (def.special === "document") {
    const data = documentPatch(body ?? {});
    await checkRelations(p.tenantId, def.relations, data);
    const res = await db.document.updateMany({ where: { id, tenantId: p.tenantId }, data });
    if (res.count === 0) throw new ApiWriteError("Nicht gefunden", 404);
    await audit(actorOf(p), "UPDATE", "Document", id, `API: ${Object.keys(data).join(", ")}`);
    return { id, updated: res.count };
  }
  if (def.special === "ticket") return patchTicket(p, id, body ?? {});
  if (def.special === "payment") return patchPayment(p, id, body ?? {});
  const { out, customData } = normalize(body, !!def.custom);
  if (def.special === "cost") await typeFromAccount(p.tenantId, out);
  // Teil-Update (#111): nur gesendete Felder prüfen und ändern
  const data = Object.fromEntries(Object.entries(parse(partialOf(def.update), out)).filter(([k]) => k in out));
  if (def.special === "cost" && body && "accountId" in body && !body.accountId) data.accountId = null; // Zuordnung lösen (#203)
  sanitizeHtmlFields(entity, data);
  if ((entity === "cost" || entity === "meter") && body && "buildingId" in body && !body.buildingId) data.buildingId = null; // ganzes Objekt
  clearFields(entity, body, data);
  await checkRelations(p.tenantId, def.relations, data);
  await checkBeforeUpdate(p.tenantId, def, id, data, body);
  if (def.special === "costAccount" && "number" in data) await accountNumberFree(p.tenantId, data.number as number | null, id);
  const before = def.special === "cost"
    ? await db.costEntry.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, propertyId: true, method: true } })
    : null;
  if (def.special === "cost" && !before) throw new ApiWriteError("Nicht gefunden", 404);
  if (def.special === "cost" && data.method) {
    if (data.method === "KEY") throw new ApiWriteError(KEY_ONLY_UI, 400);
    // neuer Schlüssel ersetzt auch den eigenen und den zweiten
    Object.assign(data, { keyId: null, method2: null, key2Id: null, share1Pct: null });
  }
  // anderes Objekt: das bisherige Gebäude gehört nicht dazu
  if (before && data.propertyId && data.propertyId !== before.propertyId && !("buildingId" in data)) data.buildingId = null;
  if ((entity === "cost" || entity === "meter") && data.buildingId) {
    const cur = await db[def.model].findFirst({ where: { id, tenantId: p.tenantId }, select: { propertyId: true, ...(entity === "meter" ? { unitId: true } : {}) } });
    if (!cur) throw new ApiWriteError("Nicht gefunden", 404);
    await checkBuilding(p.tenantId, entity, (data.propertyId as string | undefined) ?? cur.propertyId, { ...data, unitId: cur.unitId });
  }
  if (before && ("serviceStart" in data || "serviceEnd" in data)) {
    // Teil-Update: fehlende Grenze aus dem Bestand, damit nie nur eine gesetzt ist
    const cur = await db.costEntry.findFirst({ where: { id }, select: { serviceStart: true, serviceEnd: true } });
    const start = "serviceStart" in data ? (data.serviceStart as Date | undefined) : cur?.serviceStart;
    const end = "serviceEnd" in data ? (data.serviceEnd as Date | undefined) : cur?.serviceEnd;
    const pe = servicePeriodError(start, end);
    if (pe) throw new ApiWriteError(pe, 400);
  }
  // Festanteile (#133): unitShares ersetzt die Anteile; ohne unitShares bleiben sie
  let shares: { unitId: string; value: number }[] | null = null;
  if (before) {
    const method = String(data.method ?? before.method);
    if ("unitShares" in (body ?? {})) {
      const s = await costShares(p.tenantId, String(data.propertyId ?? before.propertyId), method, sharesOf(body));
      if ("error" in s) throw new ApiWriteError(s.error, 400);
      shares = s.shares;
    } else if (method === "CUSTOM" && before.method !== "CUSTOM") {
      throw new ApiWriteError("unitShares: bei Schlüssel CUSTOM mindestens eine Einheit angeben", 400);
    }
  }
  if (def.special === "lease" && ["unitId", "startDate", "endDate"].some((k) => k in data)) {
    const cur = await db.lease.findFirst({ where: { id, tenantId: p.tenantId }, select: { unitId: true, startDate: true, endDate: true } });
    if (!cur) throw new ApiWriteError("Nicht gefunden", 404);
    await checkLeaseTerm(p.tenantId, { ...cur, ...data }, body, id);
  }
  let reductions: { leaseId: string; before: RentReductionLike[] } | null = null;
  if (def.special === "rentReduction") {
    // null oder "" leert ein Feld (z. B. Wechsel von Prozent auf Betrag); geprüft wird der zusammengeführte Stand
    for (const k of ["from", "to", "pct", "amount", "reason"]) if (body && k in body && data[k] === undefined) data[k] = null;
    const cur = await db.rentReduction.findFirst({ where: { id, tenantId: p.tenantId } });
    if (!cur) throw new ApiWriteError("Nicht gefunden", 404);
    const err = reductionError({ ...cur, ...data });
    if (err) throw new ApiWriteError(err, 400);
    reductions = { leaseId: cur.leaseId, before: await reductionsOf(p.tenantId, cur.leaseId) };
  }
  if (!Object.keys(data).length && !customData && !shares) throw new ApiWriteError("Keine Felder zum Ändern", 400);
  if (Object.keys(data).length || customData) {
    const res = await db[def.model].updateMany({
      where: { id, tenantId: p.tenantId },
      data: { ...data, ...(customData ? { custom: customData } : {}) },
    });
    if (res.count === 0) throw new ApiWriteError("Nicht gefunden", 404);
  }
  if (shares) {
    await db.$transaction([
      db.costUnitShare.deleteMany({ where: { costEntryId: id } }),
      db.costUnitShare.createMany({ data: shares.map((x) => ({ ...x, costEntryId: id })) }),
    ]);
  }
  if (def.special === "costBooking") {
    const b = await db.costBooking.findFirst({ where: { id, tenantId: p.tenantId }, select: { costEntryId: true } });
    if (b) await syncCostAmount(p.tenantId, b.costEntryId);
  }
  if (reductions) await syncReductions(p.tenantId, reductions.leaseId, reductions.before);
  const droppedSteps = def.special === "lease" && data.endDate ? await dropStepsAfterEnd(p.tenantId, id) : 0;
  if (def.special === "costAccount" && data.costType) {
    await db.$transaction([
      db.costEntry.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { type: data.costType } }),
      db.expenseRule.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { costType: data.costType } }),
      db.expenseRulePart.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { costType: data.costType } }),
    ]);
  }
  const changed = [...Object.keys(data), ...(customData ? ["custom"] : []), ...(shares ? ["unitShares"] : [])];
  await audit(actorOf(p), "UPDATE", def.model[0].toUpperCase() + def.model.slice(1), id, `API: ${changed.join(", ")}`);
  return { id, updated: 1, ...(droppedSteps ? { droppedSteps } : {}) };
}

const KEY_ONLY_UI = "method: eigene Schlüssel (KEY) lassen sich nur in der Oberfläche zuweisen";

const reductionsOf = (tenantId: string, leaseId: string): Promise<RentReductionLike[]> => db.rentReduction.findMany({ where: { tenantId, leaseId } });

/** Sollstellungen nach geänderter Minderung nachziehen; erst hier geladen, weil api-ops dieses Modul importiert. */
async function syncReductions(tenantId: string, leaseId: string, before: RentReductionLike[]) {
  const { syncReductionCharges } = await import("@/lib/api-ops");
  await syncReductionCharges(tenantId, leaseId, before);
}

/** Gebäude einer Kostenposition bzw. eines Zählers am Objekt: muss zum selben Objekt gehören. */
async function checkBuilding(tenantId: string, entity: string, propertyId: string | null | undefined, data: Record<string, unknown>) {
  const buildingId = data.buildingId as string | null | undefined;
  if (!buildingId) return;
  if (entity === "meter" && data.unitId) throw new ApiWriteError(`buildingId: ${BUILDING_ONLY_PROPERTY_METER}`, 400);
  // Kosten: bei WEG über die Untergemeinschaft (subcommunityId), nicht über das Gebäude
  const err = entity === "cost"
    ? await costBuildingError(tenantId, propertyId, buildingId)
    : (await buildingInProperty(tenantId, propertyId, buildingId)) ? null : BUILDING_NOT_FOUND;
  if (err) throw new ApiWriteError(`buildingId: ${err}`, 400);
}

/** Kontenplan (#203): Mit accountId bestimmt das Konto die Kostenart; fehlende method/umlagefaehig aus den Vorgaben (#206). */
async function typeFromAccount(tenantId: string, out: Record<string, unknown>, fillDefaults = false) {
  if (!out.accountId) return;
  const a = await db.costAccount.findFirst({ where: { id: out.accountId, tenantId }, select: { costType: true, method: true, umlagefaehig: true } });
  if (!a) throw new ApiWriteError("accountId: nicht gefunden", 400);
  out.type = a.costType;
  if (fillDefaults && out.method === undefined && a.method) out.method = a.method;
  if (fillDefaults && out.umlagefaehig === undefined && a.umlagefaehig != null) out.umlagefaehig = String(a.umlagefaehig);
}

async function accountNumberFree(tenantId: string, number: number | null | undefined, exceptId?: string) {
  if (number == null) return;
  const hit = await db.costAccount.findFirst({ where: { tenantId, number, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (hit) throw new ApiWriteError(`number: ${number} ist schon vergeben`, 409);
}

/** unitShares aus dem JSON-Body: [{ unitId, value }] (#133). */
function sharesOf(body: Record<string, unknown> | undefined) {
  const raw = body?.unitShares;
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new ApiWriteError("unitShares: Array [{unitId, value}] erwartet", 400);
  return raw.map((x) => ({ unitId: String((x as Record<string, unknown>)?.unitId ?? ""), value: Number((x as Record<string, unknown>)?.value) }));
}

const PAYMENT_FIELDS = ["chargeId", "note", "documentIds"];

/** Zahlung zuordnen, lösen (chargeId null), Notiz und Belege setzen wie in der Oberfläche (#131). */
async function patchPayment(p: ApiPrincipal, id: string, body: Record<string, unknown>) {
  const other = Object.keys(body).find((k) => !PAYMENT_FIELDS.includes(k));
  if (other) throw new ApiWriteError(`${other}: nicht änderbar (nur ${PAYMENT_FIELDS.join(", ")}; Teilbetrag über split_payment)`, 400);
  if (!Object.keys(body).length) throw new ApiWriteError("Keine Felder zum Ändern", 400);
  if ("documentIds" in body && !Array.isArray(body.documentIds)) throw new ApiWriteError("documentIds: Array erwartet", 400);
  const r = await editPayment(p.tenantId, id, {
    ...("chargeId" in body ? { chargeId: body.chargeId ? String(body.chargeId) : null } : {}),
    ...("note" in body ? { note: String(body.note ?? "").trim() || null } : {}),
    ...("documentIds" in body ? { documentIds: [...new Set((body.documentIds as unknown[]).map(String))] } : {}),
  });
  if ("error" in r) throw new ApiWriteError(r.error, r.error === "Buchung nicht gefunden" ? 404 : 400);
  await audit(actorOf(p), "UPDATE", "Payment", id, `API: ${Object.keys(body).join(", ")}`);
  return { id, updated: 1 };
}

/**
 * Ticket ändern wie updateTicket in der Oberfläche (#119): reporterMessage ist keine Spalte,
 * sondern ein Verlaufseintrag; visitAt null/"" sagt den Termin ab. Anders als die Oberfläche
 * schreibt die API den Verlauf auch ohne Melder; benachrichtigt wird nur ein Melder.
 */
export async function patchTicket(p: ApiPrincipal, id: string, body: Record<string, unknown>, notify = true) {
  const { out } = normalize(body, false);
  const parsed = parse(partialOf(S.ticketUpdateSchema), out);
  const data = Object.fromEntries(Object.entries(parsed).filter(([k]) => k in out && k !== "reporterMessage"));
  if ("visitAt" in body && !data.visitAt) data.visitAt = null;
  clearFields("ticket", body, data);
  const message = parsed.reporterMessage as string | undefined;
  if (!Object.keys(data).length && !message) throw new ApiWriteError("Keine Felder zum Ändern", 400);
  await checkRelations(p.tenantId, REGISTRY.ticket.relations, data);
  const before = await db.ticket.findFirst({
    where: { id, tenantId: p.tenantId },
    select: { title: true, status: true, visitAt: true, reporterId: true, reporter: { select: { email: true } } },
  });
  if (!before) throw new ApiWriteError("Nicht gefunden", 404);
  if (Object.keys(data).length) await db.ticket.updateMany({ where: { id, tenantId: p.tenantId }, data });
  const status = data.status && data.status !== before.status ? (data.status as TicketChange["status"]) : undefined;
  const visitAt = data.visitAt as Date | null | undefined;
  const visitChanged = visitAt !== undefined && (before.visitAt?.getTime() ?? null) !== (visitAt?.getTime() ?? null);
  if (!status && !visitChanged && !message) return { id, updated: 1 };
  const title = (data.title as string | undefined) ?? before.title;
  const entry = await recordTicketUpdate(p.tenantId, p.name, { ...before, id, title }, { status, visitChanged, visitAt, message }, notify);
  await audit(actorOf(p), "UPDATE", "Ticket", id, `API: ${message ?? Object.keys(data).join(", ")}`);
  return { id, updated: 1, updateId: entry.id };
}

export async function apiDelete(p: ApiPrincipal, entity: string, id: string) {
  const def = REGISTRY[entity];
  if (!def) throw new ApiWriteError(`Unbekannte Entität: ${entity}`, 404);
  requireWrite(p);

  if (def.special === "user") {
    const target = await db.user.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, role: true } });
    if (!target) throw new ApiWriteError("Nicht gefunden", 404);
    const actor: SessionUser = { id: p.userId, tenantId: p.tenantId, homeTenantId: p.tenantId, superAdmin: false, role: p.role };
    if (!canDeleteUser(actor, target.role, target.id)) throw new ApiWriteError("Löschen nicht erlaubt", 403);
    await db.user.delete({ where: { id: target.id } });
    return { id, deleted: 1 };
  }

  if (def.special === "document") {
    // wie in der Oberfläche hart: Datei im Storage und Datensatz
    const doc = await db.document.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, name: true, storageKey: true } });
    if (!doc) throw new ApiWriteError("Nicht gefunden", 404);
    await db.document.delete({ where: { id: doc.id } });
    await deleteDocumentStorage(doc.storageKey);
    await audit(actorOf(p), "DELETE", "Document", id, `API: ${doc.name}`);
    return { id, deleted: 1 };
  }

  if (def.special === "costBooking") {
    const b = await db.costBooking.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, costEntryId: true } });
    if (!b) throw new ApiWriteError("Nicht gefunden", 404);
    await db.costBooking.delete({ where: { id: b.id } });
    await syncCostAmount(p.tenantId, b.costEntryId);
    return { id, deleted: 1 };
  }

  if (def.special === "rentReduction") {
    const r = await db.rentReduction.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, leaseId: true } });
    if (!r) throw new ApiWriteError("Nicht gefunden", 404);
    const before = await reductionsOf(p.tenantId, r.leaseId);
    await db.rentReduction.delete({ where: { id: r.id } });
    await syncReductions(p.tenantId, r.leaseId, before);
    return { id, deleted: 1 };
  }

  // Teilbetrag zurück an die ursprüngliche Zahlung wie in der Oberfläche (#131)
  if (def.special === "payment") {
    if (!(await deletePayment(p.tenantId, id))) throw new ApiWriteError("Nicht gefunden", 404);
    return { id, deleted: 1 };
  }

  if (def.model === "building" && (await buildingHasCosts(p.tenantId, id))) throw new ApiWriteError(BUILDING_HAS_COSTS, 409);
  if (def.model === "building") await pauseUnitRules(p.tenantId, { buildingId: id });
  if (def.model === "unit") await pauseUnitRules(p.tenantId, { id });
  const res = await db[def.model].deleteMany({ where: { id, tenantId: p.tenantId } });
  if (res.count === 0) throw new ApiWriteError("Nicht gefunden", 404);
  return { id, deleted: res.count };
}
