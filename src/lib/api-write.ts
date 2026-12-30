import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { roleAllows, WRITE_ROLES, assignableRoles, canDeleteUser, type SessionUser } from "@/lib/rbac";
import type { ApiPrincipal } from "@/lib/api-auth";
import * as S from "@/lib/schemas";
import * as X from "@/lib/api-schemas";
import { ApiWriteError } from "@/lib/api-error";
import { enumValues, isOptional, modelOf } from "@/lib/api-model";
import { FEATURES, measureError, parseFeatures } from "@/lib/unit-file";
import { unitShareSum } from "@/lib/weg-validation";
import { deleteDocumentStorage } from "@/lib/document-file";
import { audit } from "@/lib/audit";
import { recordTicketUpdate, type TicketChange } from "@/lib/ticket-history";
import { editPayment, deletePayment } from "@/lib/payment-edit";
import { costShares } from "@/lib/cost-shares";
import { servicePeriodError } from "@/lib/billing-period";
import { syncCostAmount } from "@/lib/cost-booking-db";
import { BUILDING_HAS_COSTS, buildingHasCosts, pauseUnitRules } from "@/lib/scope-delete";
import { sanitizeMailHtml } from "@/server/mail-sanitize";
import { reductionError, type RentReductionLike } from "@/lib/rent-components";
import { BUILDING_NOT_FOUND, BUILDING_ONLY_PROPERTY_METER, buildingInProperty, costBuildingError } from "@/lib/building-scope";

// Generische, mandanten-gescopte Schreibschicht für REST-API + MCP.
// Nutzt dieselben zod-Schemas wie die Server Actions (Feld-Whitelist, Enums,
// Coercion) — JSON-Eingaben werden vorher zu Strings normalisiert, damit die
// FormData-orientierten Schemas greifen. Jede Relation-ID wird gegen den
// Mandanten geprüft (kein Fremdzugriff, keine Mass-Assignment).

export { ApiWriteError };

type Def = {
  model: string; // Prisma-Delegate (camelCase)
  create: z.ZodTypeAny;
  update?: z.ZodTypeAny; // fehlt → nicht aktualisierbar
  relations?: Record<string, string>; // Feld → Delegate für Tenant-Prüfung
  custom?: boolean; // Json-Feld `custom` erlaubt
  special?: "lease" | "resolution" | "agenda" | "user" | "document" | "ticket" | "payment" | "cost" | "subcommunity" | "costAccount" | "costBooking" | "rentReduction" | "appointment" | "measure";
  upsertBy?: string[]; // Felder für Upsert-Where (statt create)
  /** Eingaben neben den Feldern des Schemas, mit Kurzbeschreibung für list_entities */
  extra?: Record<string, string>;
};

const FEATURE_HINT = `Merkmale {${FEATURES.map((f) => f.key).join(", ")}}; Ändern ergänzt, null entfernt ein Merkmal`;
const KEY_HINT = {
  keyId: "eigener Verteilschlüssel (allocation-key) zu method KEY",
  method2: "zweiter Schlüssel, kombiniert mit method",
  key2Id: "eigener Verteilschlüssel zu method2 KEY",
  share1Pct: "Anteil des ersten Schlüssels in % (Standard 50)",
};

// Zuordnungen inkl. Vorgang (#99); PATCH löst mit null/"" eine Zuordnung
const DOCUMENT_RELATIONS = {
  propertyId: "property", unitId: "unit", personId: "person",
  leaseId: "lease", ticketId: "ticket", maintenanceContractId: "maintenanceContract", insuranceId: "insurance", contractId: "contract", costEntryId: "costEntry",
  noteId: "note", measureId: "unitMeasure",
};

/**
 * Teil-Update eines Dokuments (#86): nur gesendete Felder ändern sich, `null` oder `""`
 * löst eine Zuordnung. Die generische Normalisierung verwirft null, daher eigener Weg.
 */
export const DOCUMENT_FIELDS = ["name", "category", ...Object.keys(DOCUMENT_RELATIONS), ...Object.keys(X.documentExtraApi.shape)];
export function documentPatch(body: Record<string, unknown>) {
  const allowed = DOCUMENT_FIELDS;
  const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new ApiWriteError(`Unbekannte Felder: ${unknown.join(", ")}. Möglich: ${allowed.join(", ")}`, 400);
  const data: Record<string, unknown> = {};
  const extra = normalize(Object.fromEntries(Object.entries(body).filter(([k, v]) => k in X.documentExtraApi.shape && !isEmpty(v))), false).out;
  Object.assign(data, parse(X.documentExtraApi, extra));
  for (const k of Object.keys(X.documentExtraApi.shape)) if (k in body && isEmpty(body[k])) data[k] = clearedValue("Document", k);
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
  if (!Object.keys(data).length) throw new ApiWriteError(`Keine änderbaren Felder (${allowed.join(", ")})`, 400);
  return data;
}

export const actorOf = (p: ApiPrincipal): SessionUser => ({ id: p.userId, tenantId: p.tenantId, homeTenantId: p.tenantId, superAdmin: false, role: p.role, name: p.name });

// prisma[model] dynamisch. Prisma-Delegates sind camelCase des Modellnamens.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

export const REGISTRY: Record<string, Def> = {
  property: { model: "property", create: X.propertyApi, update: X.propertyApi, relations: { landlordId: "person" }, custom: true, extra: { features: FEATURE_HINT } },
  building: { model: "building", create: S.buildingSchema, update: S.buildingSchema, relations: { propertyId: "property" } },
  unit: { model: "unit", create: X.unitApi, update: X.unitApi, relations: { buildingId: "building" }, custom: true, extra: { features: FEATURE_HINT } },
  // Zählernummer/Art und Ablesungen korrigieren (#139); Zählerwechsel über die Operation exchange_meter (#141)
  meter: { model: "meter", create: S.meterCreateSchema, update: S.meterUpdateSchema, relations: { unitId: "unit", propertyId: "property", buildingId: "building" } },
  reading: { model: "meterReading", create: S.readingSchema, update: S.readingSchema.omit({ meterId: true }), relations: { meterId: "meter" } },
  person: { model: "person", create: S.personSchema, update: S.personSchema, custom: true },
  owner: { model: "owner", create: S.ownerSchema, update: S.ownerSchema.pick({ share: true }), relations: { personId: "person", unitId: "unit" } },
  lease: {
    model: "lease",
    create: X.leaseCreateApi,
    update: S.leaseUpdateSchema,
    extra: { personIds: "beim Anlegen: Array für mehrere Mieter" },
    relations: { unitId: "unit", personId: "person" },
    custom: true,
    special: "lease",
  },
  // Mitmieter (#118): weitere Person an einen bestehenden Vertrag, gleiche Person nur einmal
  renter: { model: "renter", create: S.renterSchema, update: S.renterSchema.pick({ moveIn: true, moveOut: true }), relations: { leaseId: "lease", personId: "person" } },
  note: { model: "note", create: S.noteSchema, update: S.noteSchema, relations: { propertyId: "property", unitId: "unit", personId: "person", contractId: "contract", leaseId: "lease" } },
  occupancy: { model: "leaseOccupancy", create: X.occupancyApi, update: X.occupancyApi.omit({ leaseId: true }), relations: { leaseId: "lease" }, upsertBy: ["leaseId", "validFrom"] },
  component: { model: "rentComponent", create: S.rentComponentSchema, update: S.rentComponentSchema.omit({ leaseId: true }), relations: { leaseId: "lease" } },
  adjustment: { model: "rentAdjustment", create: S.rentAdjustmentSchema, update: S.rentAdjustmentSchema.omit({ leaseId: true, type: true }), relations: { leaseId: "lease" } },
  // Mietminderung (#265): erzeugte Sollstellungen werden nachgezogen, der Vertrag bleibt beim Ändern
  "rent-reduction": {
    model: "rentReduction", create: S.rentReductionSchema, update: S.rentReductionSchema.omit({ leaseId: true }),
    relations: { leaseId: "lease" }, special: "rentReduction",
  },
  deposit: { model: "deposit", create: S.depositSchema, update: S.depositSchema.omit({ leaseId: true }), relations: { leaseId: "lease", accountId: "account" }, upsertBy: ["leaseId"] },
  account: { model: "account", create: S.accountSchema, update: S.accountSchema },
  // Zeitraum, Fälligkeit, Betrag, Text ändern (#132); Zahlungen bleiben zugeordnet
  charge: { model: "charge", create: S.chargeSchema, update: S.chargeUpdateSchema, relations: { leaseId: "lease" } },
  // ändern nur Zuordnung, Notiz, Belege (#131); Teilbetrag über die Operation split_payment
  // contractId: Umsatz einem Vertrag zuordnen, null oder "" löst die Zuordnung
  payment: { model: "payment", create: X.paymentApi, update: X.paymentApi, relations: { chargeId: "charge", accountId: "account", contractId: "contract" }, special: "payment", extra: { documentIds: "beim Ändern: Array der Belege" } },
  // Verträge mit Versorgern und Dienstleistern (Strom, Wasser, Reinigung, Rente …); Zahlungen über payment.contractId
  contract: { model: "contract", create: S.contractApiSchema, update: S.contractApiSchema, relations: { propertyId: "property", contractorId: "contractor" } },
  mandate: { model: "sepaMandate", create: X.mandateApi, update: X.mandateApi.omit({ personId: true }), relations: { personId: "person" } },
  // unitShares [{unitId, value}] für Schlüssel CUSTOM (#133)
  // accountId (#203): Konto aus dem Kontenplan, die Kostenart folgt dem Konto; null löst die Zuordnung
  cost: { model: "costEntry", create: X.costApi, update: X.costApi, relations: { propertyId: "property", subcommunityId: "subcommunity", buildingId: "building", accountId: "costAccount", paymentId: "payment" }, special: "cost", extra: { unitShares: "bei method CUSTOM: [{unitId, value, leaseId?}]", ...KEY_HINT } },
  // Kontenplan (#202, #203): Nummer je Mandant eindeutig; geänderte Kostenart gilt für alle Positionen und Regeln des Kontos
  "cost-account": { model: "costAccount", create: X.costAccountApi, update: X.costAccountApi, special: "costAccount" },
  // Einzelbuchungen (#204): Betrag der Kostenposition = Summe; gleiche externalId legt nichts doppelt an
  "cost-booking": {
    model: "costBooking", create: S.costBookingSchema, update: S.costBookingSchema.omit({ costEntryId: true, externalId: true }),
    relations: { costEntryId: "costEntry", paymentId: "payment" }, special: "costBooking",
  },
  // Untergemeinschaft einer WEG (#134); Einheiten über die Operation assign_subcommunity_units
  subcommunity: { model: "subcommunity", create: S.subcommunitySchema, update: S.subcommunitySchema.pick({ name: true }), special: "subcommunity" },
  "economic-plan": { model: "economicPlan", create: X.economicPlanApi, update: S.economicPlanSchema.pick({ totalAmount: true, note: true }), relations: { propertyId: "property", subcommunityId: "subcommunity" }, upsertBy: ["propertyId", "year"] },
  reserve: { model: "reserve", create: S.reserveSchema, update: S.reserveSchema.pick({ name: true }), relations: { propertyId: "property", subcommunityId: "subcommunity" } },
  "reserve-transaction": { model: "reserveTransaction", create: S.reserveTxSchema, update: S.reserveTxSchema.omit({ reserveId: true }), relations: { reserveId: "reserve" } },
  meeting: { model: "meeting", create: S.meetingCreateSchema, update: S.meetingUpdateSchema, relations: { propertyId: "property" } },
  agenda: { model: "agendaItem", create: S.agendaSchema, update: X.agendaUpdateApi, relations: { meetingId: "meeting" }, special: "agenda" },
  resolution: { model: "resolution", create: S.resolutionSchema, update: S.resolutionSchema.omit({ propertyId: true }), relations: { propertyId: "property", meetingId: "meeting", subcommunityId: "subcommunity" }, special: "resolution" },
  appointment: { model: "appointment", create: S.appointmentSchema, update: S.appointmentSchema, relations: { propertyId: "property" }, special: "appointment", extra: { personIds: "Array: Teilnehmer", documentIds: "Array: Dokumente" } },
  // Maßnahmen der Haus-/Wohnungsakte mit Kosten und Verlauf
  measure: { model: "unitMeasure", create: S.measureSchema, update: S.measureUpdateSchema, relations: { propertyId: "property", unitId: "unit", contractorId: "contractor", ticketId: "ticket" }, special: "measure" },
  "measure-cost": { model: "measureCost", create: X.measureCostApi, update: S.measureCostSchema.omit({ measureId: true }), relations: { measureId: "unitMeasure", paymentId: "payment" } },
  "measure-comment": { model: "measureComment", create: S.measureCommentSchema, update: S.measureCommentSchema.omit({ measureId: true }), relations: { measureId: "unitMeasure" } },
  task: { model: "task", create: X.taskApi, update: X.taskApi },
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
  loan: { model: "loan", create: S.loanApiSchema, update: S.loanApiSchema, relations: { propertyId: "property" } },
  "property-tax": { model: "propertyTax", create: S.propertyTaxSchema, update: S.propertyTaxSchema.omit({ propertyId: true }), relations: { propertyId: "property" }, upsertBy: ["propertyId"] },
  "land-parcel": { model: "landParcel", create: S.landParcelSchema, update: S.landParcelSchema, relations: { propertyId: "property" } },
  "land-register-entry": { model: "landRegisterEntry", create: S.landRegisterEntrySchema, update: S.landRegisterEntrySchema, relations: { propertyId: "property", documentId: "document" } },
  acquisition: { model: "propertyAcquisition", create: S.acquisitionSchema, update: S.acquisitionSchema.omit({ propertyId: true }), relations: { propertyId: "property", documentId: "document" }, upsertBy: ["propertyId"] },
  template: { model: "template", create: S.templateSchema, update: S.templateSchema },
  "custom-field": { model: "customFieldDef", create: S.customFieldDefSchema, update: S.customFieldDefSchema.pick({ label: true }) },
  user: { model: "user", create: S.userCreateSchema, update: S.userEditSchema, relations: { personId: "person" }, special: "user" },
  // Anlegen nur über die Operation upload_document (ohne Datei kein Datensatz), hier umhängen + löschen (#86)
  document: { model: "document", create: S.documentEditSchema, update: S.documentEditSchema, relations: DOCUMENT_RELATIONS, special: "document" },
};

export const ENTITIES = Object.keys(REGISTRY);

function requireWrite(p: ApiPrincipal) {
  if (!roleAllows(p.role, WRITE_ROLES)) throw new ApiWriteError("Keine Schreibberechtigung", 403);
}

const isEmpty = (v: unknown) => v === null || (typeof v === "string" && !v.trim());
const modelName = (def: Def) => def.model[0].toUpperCase() + def.model.slice(1);
const shapeOf = (schema: z.ZodTypeAny | undefined): string[] => Object.keys((schema as unknown as { shape?: object } | undefined)?.shape ?? {});

/** Wert eines geleerten Felds: null, wo das Datenmodell es zulässt, Liste wird leer; Pflichtfelder lehnen ab. */
function clearedValue(model: string, field: string): null | [] {
  if (isOptional(model, field)) return null;
  if (modelOf(model)?.fields.some((f) => f.name === field && f.isList)) return [];
  throw new ApiWriteError(`${field}: Pflichtfeld, darf nicht leer sein`, 400);
}

/** Geleerte Felder eines Teil-Updates (null oder ""); normalize und die Schemas verwerfen beides sonst. */
function clearFields(def: Def, body: Record<string, unknown>, data: Record<string, unknown>) {
  const model = modelName(def), fields = shapeOf(def.update);
  for (const k of Object.keys(body)) {
    if (!isEmpty(body[k]) || !fields.includes(k) || k === "reporterMessage") continue;
    // Pflichttexte ("" für den Vornamen) prüft das Schema selbst
    const f = modelOf(model)?.fields.find((x) => x.name === k);
    if (body[k] !== null && f?.isRequired && f.type === "String" && f.kind !== "enum") continue;
    data[k] = clearedValue(model, k);
  }
}

/** Eingaben neben dem Schema: custom, Sonderfelder. */
const extrasOf = (def: Def) => [...(def.custom ? ["custom"] : []), ...Object.keys(def.extra ?? {})];
/** Unbekannte Felder ablehnen statt sie still zu verwerfen. */
function onlyKnown(def: Def, body: Record<string, unknown>, mode: "create" | "update") {
  const allowed = [...shapeOf(mode === "create" ? def.create : def.update), ...extrasOf(def)];
  const other = Object.keys(body ?? {}).filter((k) => !allowed.includes(k));
  if (!other.length) return;
  const fixed = mode === "update" ? other.filter((k) => shapeOf(def.create).includes(k)) : [];
  throw new ApiWriteError(
    fixed.length === other.length ? `Nachträglich nicht änderbar: ${fixed.join(", ")}. Möglich: ${allowed.join(", ")}` : `Unbekannte Felder: ${other.join(", ")}. Möglich: ${allowed.join(", ")}`, 400);
}

/** Merkmale von Objekt, Gebäude, Einheit: nur gesendete ändern, null entfernt. */
function mergeFeatures(cur: unknown, raw: unknown) {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) throw new ApiWriteError("features: Objekt {Merkmal: Wert} erwartet", 400);
  const all = { ...((cur as Record<string, unknown>) ?? {}), ...(raw as Record<string, unknown>) };
  const unknown = Object.keys(raw).filter((k) => !FEATURES.some((f) => f.key === k));
  if (unknown.length) throw new ApiWriteError(`features: unbekannt ${unknown.join(", ")}. Möglich: ${FEATURES.map((f) => f.key).join(", ")}`, 400);
  for (const f of FEATURES) {
    const v = (raw as Record<string, unknown>)[f.key];
    if (f.type === "bool" && !isEmpty(v ?? null) && !["true", "false", "1", "0"].includes(String(v))) throw new ApiWriteError(`features.${f.key}: true oder false erwartet`, 400);
  }
  const f = parseFeatures((k) => {
    const v = all[k.slice(2)];
    return v == null ? null : v === true || v === "true" ? "1" : v === false || v === "false" ? "0" : String(v);
  });
  if ("error" in f) throw new ApiWriteError(`features: ${String(f.error)}`, 400);
  return f;
}

/** Verteilschlüssel einer Kostenposition: eigener Schlüssel, zweiter Schlüssel, Anteil. */
async function costKeys(tenantId: string, propertyId: string, method: unknown, body: Record<string, unknown>, cur?: Record<string, unknown> | null) {
  const { parseKeyFields } = await import("@/server/key-fields");
  const val = (k: string) => (k in body ? body[k] : undefined);
  const key = (m: unknown, id: unknown) => (isEmpty(m ?? null) ? "" : m === "KEY" ? `KEY:${isEmpty(id ?? null) ? "" : id}` : String(m));
  const fd = new FormData();
  // neuer erster Schlüssel ersetzt auch den zweiten, wenn dieser nicht mitkommt
  const keep = !!cur && val("method") === undefined && val("keyId") === undefined;
  fd.set("method", key(method ?? (val("keyId") ? "KEY" : cur?.method), val("keyId") ?? (keep || method === undefined ? cur?.keyId : null)));
  const m2 = val("method2") !== undefined ? val("method2") : val("key2Id") ? "KEY" : keep ? cur?.method2 : null;
  fd.set("method2", key(m2, val("key2Id") ?? (keep && m2 === cur?.method2 ? cur?.key2Id : null)));
  const share = val("share1Pct") !== undefined ? val("share1Pct") : keep ? cur?.share1Pct : null;
  if (share != null) fd.set("share1Pct", String(share));
  for (const k of ["method", "method2"]) if (fd.get(k) === "KEY:") throw new ApiWriteError(`${k === "method" ? "keyId" : "key2Id"}: bei Schlüssel KEY erforderlich`, 400);
  const r = await parseKeyFields(fd, tenantId, propertyId, { allowCustom: true });
  if ("error" in r) throw new ApiWriteError(r.error, 400);
  return r.data as Record<string, unknown>;
}
const KEY_FIELDS = ["keyId", "method2", "key2Id", "share1Pct"];
const usesKeys = (body: Record<string, unknown>) => KEY_FIELDS.some((k) => k in (body ?? {})) || String(body?.method ?? "").startsWith("KEY");
/** `method: "KEY:<id>"` (Schreibweise der Oberfläche) in method + keyId zerlegen. */
function splitKeys(body: Record<string, unknown>) {
  const out = { ...(body ?? {}) };
  for (const [m, id] of [["method", "keyId"], ["method2", "key2Id"]] as const) {
    const v = out[m];
    if (typeof v === "string" && v.startsWith("KEY:")) { out[m] = "KEY"; out[id] = v.slice(4); }
  }
  return out;
}

/** Umsatz einer Kostenposition: Ausgang oder Erstattung, noch nirgends sonst zugeordnet. */
async function checkCostPayment(tenantId: string, paymentId: unknown, exceptCost?: string) {
  if (!paymentId) return;
  const pay = await db.payment.findFirst({
    where: { id: paymentId, tenantId },
    select: { chargeId: true, transferAccountId: true, costEntry: { select: { id: true } }, partnerEntry: { select: { id: true } }, costBookings: { select: { id: true }, take: 1 } },
  });
  if (!pay) throw new ApiWriteError("paymentId: nicht gefunden", 400);
  if (pay.chargeId || pay.transferAccountId || pay.partnerEntry || pay.costBookings?.length || (pay.costEntry && pay.costEntry.id !== exceptCost))
    throw new ApiWriteError("paymentId: der Umsatz ist schon zugeordnet", 409);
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
  if (!r.success) throw new ApiWriteError([...new Set(r.error.issues.map((i) => issueText(i, input)))].join("; ") || "Ungültige Eingabe", 400);
  return r.data as Record<string, unknown>;
}
/** Meldung mit Feldname; fehlende Pflichtfelder und feste Werte in Klartext. */
function issueText(i: z.core.$ZodIssue, input: Record<string, unknown>): string {
  const key = i.path.join(".");
  if (!key) return i.message;
  if (!i.message.startsWith("Invalid")) return `${key}: ${i.message}`; // eigene Meldung des Schemas
  if (i.path.length === 1 && (input[key] === undefined || isEmpty(input[key]))) return `${key}: erforderlich${i.code === "invalid_value" ? ` (${i.values.join(", ")})` : ""}`;
  return `${key}: ${i.code === "invalid_value" ? `eines von ${i.values.join(", ")}` : i.message}`;
}

/** Eingabe-Schema als JSON-Schema, daraus Pflichtfelder und erlaubte Werte. */
function describeSchema(schema: z.ZodTypeAny | undefined) {
  if (!schema) return { required: [] as string[], values: {} as Record<string, string[]> };
  const js = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, Record<string, unknown>> };
  const values: Record<string, string[]> = {};
  const find = (o: Record<string, unknown> | undefined): string[] => {
    if (!o) return [];
    if (Array.isArray(o.enum)) return o.enum.map(String);
    if ("const" in o) return [String(o.const)];
    if (o.type === "array") return find(o.items as Record<string, unknown>);
    return (["anyOf", "allOf", "oneOf"] as const).flatMap((k) => (Array.isArray(o[k]) ? (o[k] as Record<string, unknown>[]).flatMap(find) : []));
  };
  for (const [k, v] of Object.entries(js.properties ?? {})) {
    const e = [...new Set(find(v))].filter(Boolean);
    if (e.length) values[k] = e;
  }
  const probe = schema.safeParse({});
  const required = probe.success ? [] : [...new Set(probe.error.issues.map((i) => String(i.path[0] ?? "")).filter(Boolean))];
  return { required, values };
}

const TYPE_NAMES: Record<string, string> = { String: "string", Int: "integer", Float: "number", Decimal: "number", Boolean: "boolean", DateTime: "date", Json: "object" };

/** Entitäten mit Feldern; mit `entity` zusätzlich Typ, erlaubte Werte und Leerbarkeit je Feld. */
export function listEntities(only?: string) {
  if (only && !REGISTRY[only]) throw new ApiWriteError(`Unbekannte Entität: ${only}. Möglich: ${ENTITIES.join(", ")}`, 404);
  return ENTITIES.filter((e) => !only || e === only).map((entity) => {
    const def = REGISTRY[entity], model = modelName(def);
    const create = describeSchema(def.create), updatable = shapeOf(def.update);
    const creatable = def.special !== "document";
    // Dokumente ändern nimmt mehr Felder als der Dialog der Oberfläche
    const doc = def.special === "document" ? [...Object.keys(DOCUMENT_RELATIONS), ...Object.keys(X.documentExtraApi.shape)] : [];
    const names = [...new Set([...shapeOf(def.create), ...updatable, ...doc])];
    const clearable = def.update ? [...new Set([...updatable, ...doc])].filter((k) => isOptional(model, k)) : [];
    const base = {
      entity,
      // Dokumente entstehen nur per upload_document (#139: Anlegen und Ändern getrennt melden)
      creatable,
      updatable: !!def.update,
      writable: !!def.update || !!def.upsertBy,
      fields: names,
      required: creatable ? create.required : [],
      relations: def.relations ? Object.keys(def.relations) : [],
      ...(extrasOf(def).length ? { extra: { ...(def.custom ? { custom: "eigene Felder {schlüssel: Wert} (Definition: entity custom-field)" } : {}), ...def.extra } } : {}),
      ...(def.special === "payment" ? { updateFields: PAYMENT_FIELDS } : def.update ? { updateFields: [...new Set([...updatable, ...doc])] } : {}),
    };
    if (!only) return base;
    const values = { ...describeSchema(def.update).values, ...create.values, ...(doc.length ? describeSchema(X.documentExtraApi).values : {}) };
    return {
      ...base,
      details: Object.fromEntries(names.map((k) => {
        const f = modelOf(model)?.fields.find((x) => x.name === k);
        const v = f?.type === "Boolean" ? undefined : (values[k] ?? (f?.kind === "enum" ? enumValues(f.type) : undefined));
        return [k, {
          type: (f?.kind === "enum" ? "string" : f ? (TYPE_NAMES[f.type] ?? "string") : "string") + (f?.isList ? "[]" : ""),
          ...(v ? { values: v } : {}),
          required: base.required.includes(k),
          clearable: clearable.includes(k),
        }];
      })),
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
  if (def.special === "cost") body = splitKeys(body);
  onlyKnown(def, body, "create");
  const { out, customData } = normalize(withoutExtras(def, body), !!def.custom);
  if (def.special === "cost") await typeFromAccount(p.tenantId, out, true);
  // Kontenplan: ohne umlagefaehig keine Vorgabe, ebenso leere Werte
  const data = parse(def.create, Object.fromEntries(Object.entries(out).filter(([, v]) => v !== "")));
  if (def.extra?.features && !isEmpty(body?.features ?? null)) data.features = mergeFeatures({}, body.features);
  sanitizeHtmlFields(entity, data);
  await checkRelations(p.tenantId, def.relations, data);
  const tenantId = p.tenantId;
  if (def.special === "costAccount") await accountNumberFree(tenantId, data.number as number | null);
  if (entity === "cost" || entity === "meter") await checkBuilding(tenantId, entity, data.propertyId as string | undefined, data);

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

  // Wirtschaftsplan einer Untergemeinschaft (#42) steht in eigener Tabelle
  if (def.model === "economicPlan") {
    const { subcommunityId, propertyId, year, ...rest } = data;
    if (subcommunityId) {
      if (!(await db.subcommunity.findFirst({ where: { id: subcommunityId, propertyId, tenantId }, select: { id: true } }))) throw new ApiWriteError("subcommunityId: gehört nicht zum Objekt", 400);
      const row = await db.subcommunityPlan.upsert({ where: { subcommunityId_year: { subcommunityId, year } }, create: { ...rest, subcommunityId, year, tenantId }, update: rest });
      return { id: row.id, entity: "subcommunity-plan" };
    }
    delete data.subcommunityId;
  }
  if (def.model === "owner") await checkOwnerSum(tenantId, String(data.unitId), Number(data.share));
  if (def.model === "renter" || def.model === "rentComponent" || def.model === "contract") checkOrder(def.model, data);
  if (def.model === "measureCost") await measurePayment(tenantId, data);

  if (def.upsertBy) {
    const where = Object.fromEntries(def.upsertBy.map((k) => [k, data[k]]));
    const whereKey = def.upsertBy.length > 1 ? { [def.upsertBy.join("_")]: where } : where;
    const { ...updateData } = data;
    for (const k of def.upsertBy) delete updateData[k];
    for (const k of Object.keys(body ?? {})) if (isEmpty(body[k]) && isOptional(modelName(def), k)) updateData[k] = null;
    const row = await db[def.model].upsert({
      where: whereKey,
      create: { ...data, tenantId, ...(customData ? { custom: customData } : {}) },
      update: updateData,
    });
    return { id: row.id };
  }

  if (def.special === "lease") {
    const { unitId, personId, ...rest } = data as { unitId: string; personId?: string };
    // Mehrere Mieter wie im Web-Formular (#118): personIds zusätzlich zu personId, ohne Duplikate
    const extra = Array.isArray(body?.personIds) ? body.personIds.map(String) : [];
    const personIds = [...new Set([personId, ...extra].filter((v): v is string => !!v))];
    if (!personIds.length) throw new ApiWriteError("personId oder personIds erforderlich", 400);
    if (extra.length && (await db.person.count({ where: { id: { in: personIds }, tenantId } })) !== personIds.length)
      throw new ApiWriteError("personIds: nicht gefunden", 400);
    const row = await db.lease.create({
      data: {
        ...rest, tenantId, unitId, ...(customData ? { custom: customData } : {}),
        renters: { create: personIds.map((pid) => ({ tenantId, personId: pid })) },
      },
    });
    return { id: row.id };
  }

  if (def.special === "cost") {
    if (usesKeys(body)) Object.assign(data, await costKeys(tenantId, String(data.propertyId), data.method, body));
    if (data.s35aAmount != null && !data.s35aKind) throw new ApiWriteError("s35aAmount: nur mit s35aKind", 400);
    await checkCostPayment(tenantId, data.paymentId);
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

  if (def.special === "appointment") {
    const links = await appointmentPeople(tenantId, body, "connect");
    const row = await db.appointment.create({ data: { ...data, ...links, tenantId } });
    return { id: row.id };
  }

  if (def.special === "measure") {
    // Einheit bestimmt das Objekt; ohne Einheit = Maßnahme am Haus
    if (data.unitId) {
      const unit = await db.unit.findFirst({ where: { id: data.unitId, tenantId }, select: { building: { select: { propertyId: true } } } });
      if (data.propertyId && data.propertyId !== unit.building.propertyId) throw new ApiWriteError("unitId: gehört zu einem anderen Objekt", 400);
      data.propertyId = unit.building.propertyId;
    }
    if (!data.propertyId) throw new ApiWriteError("propertyId oder unitId erforderlich", 400);
    if (data.tax !== "VERTEILT") data.spreadYears = null;
    const err = measureError(data as Parameters<typeof measureError>[0]);
    if (err) throw new ApiWriteError(err, 400);
    const row = await db.unitMeasure.create({ data: { ...data, tenantId } });
    return { id: row.id };
  }

  if (def.model === "measureComment") data.authorName = p.name ?? null;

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

/** Sonderfelder gehen nicht durch das Schema. */
const withoutExtras = (def: Def, body: Record<string, unknown>) => Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => !(def.extra && k in def.extra)));

/** Eigentümeranteile einer Einheit zusammen höchstens 1000 ‰. */
async function checkOwnerSum(tenantId: string, unitId: string, share: number, exceptId?: string) {
  const sum = await db.owner.aggregate({ where: { unitId, tenantId, ...(exceptId ? { id: { not: exceptId } } : {}) }, _sum: { share: true } });
  if (unitShareSum([sum._sum.share ?? 0, share]) > 1000) throw new ApiWriteError("share: Summe der Eigentümeranteile dieser Einheit überschreitet 1000 ‰", 400);
}

function checkOrder(model: string, d: Record<string, unknown>) {
  const [a, b] = model === "renter" ? ["moveIn", "moveOut"] : model === "contract" ? ["startDate", "endDate"] : ["effectiveDate", "endDate"];
  if (d[a] && d[b] && (d[b] as Date) < (d[a] as Date)) throw new ApiWriteError(`${b}: liegt vor ${a}`, 400);
}

/** Maßnahmenkosten aus einem Umsatz wie in der Oberfläche: Ausgang, noch keiner Maßnahme zugeordnet, voller Betrag. */
async function measurePayment(tenantId: string, data: Record<string, unknown>) {
  if (!data.paymentId) return;
  const pay = await db.payment.findFirst({
    where: { id: data.paymentId, tenantId },
    select: { date: true, amount: true, direction: true, transferAccountId: true, measureCosts: { select: { id: true } }, costEntry: { select: { id: true } }, partnerEntry: { select: { id: true } }, _count: { select: { costBookings: true } } },
  });
  if (!pay) throw new ApiWriteError("paymentId: nicht gefunden", 400);
  if (pay.direction !== "AUSGANG") throw new ApiWriteError("paymentId: nur Ausgänge können Kosten sein", 400);
  if (pay.measureCosts.length) throw new ApiWriteError("paymentId: der Umsatz ist schon einer Maßnahme zugeordnet", 409);
  if (Math.abs(Number(data.amount) - Number(pay.amount)) >= 0.005) throw new ApiWriteError(`amount: entspricht nicht dem Betrag des Umsatzes (${Number(pay.amount)})`, 400);
  data.date = pay.date;
  // noch nicht als Kosten gebucht: im Assistenten offen halten, sonst fehlt der Betrag in Anlage V und Abrechnung
  if (!pay.costEntry && !pay._count.costBookings && !pay.partnerEntry && !pay.transferAccountId)
    await db.payment.update({ where: { id: data.paymentId }, data: { reviewedAt: null, skippedAt: null } });
}

/** Teilnehmer und Dokumente eines Termins; nur gesendete Listen ändern sich. */
async function appointmentPeople(tenantId: string, body: Record<string, unknown>, mode: "connect" | "set") {
  const out: Record<string, unknown> = {};
  for (const [k, model, rel] of [["personIds", "person", "persons"], ["documentIds", "document", "documents"]] as const) {
    if (!(k in (body ?? {}))) continue;
    const ids = body[k] == null ? [] : body[k];
    if (!Array.isArray(ids)) throw new ApiWriteError(`${k}: Array erwartet`, 400);
    const want = [...new Set(ids.map(String))];
    if (want.length && (await db[model].count({ where: { id: { in: want }, tenantId } })) !== want.length) throw new ApiWriteError(`${k}: nicht gefunden`, 400);
    out[rel] = { [mode]: want.map((id) => ({ id })) };
  }
  return out;
}

/** Benutzer ändern mit denselben Regeln wie in der Oberfläche; Passwörter bleiben außen vor. */
async function patchUser(p: ApiPrincipal, id: string, data: Record<string, unknown>) {
  const target = await db.user.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, role: true } });
  if (!target) throw new ApiWriteError("Nicht gefunden", 404);
  const may = assignableRoles(p.role), role = (data.role ?? target.role) as SessionUser["role"];
  if (!(target.id === p.userId || may.includes(target.role)) || !(role === target.role || may.includes(role))) throw new ApiWriteError("Für diese Rolle fehlt die Berechtigung", 403);
  if (data.email) {
    const other = await db.user.findUnique({ where: { email: data.email }, select: { id: true } });
    if (other && other.id !== id) throw new ApiWriteError("email: bereits vergeben", 409);
  }
}

/** Prüfungen vor dem Ändern, die den bisherigen Stand brauchen. */
async function checkBeforeUpdate(p: ApiPrincipal, entity: string, def: Def, id: string, data: Record<string, unknown>) {
  const current = async (): Promise<Record<string, unknown>> => {
    const row = await db[def.model].findFirst({ where: { id, tenantId: p.tenantId } });
    if (!row) throw new ApiWriteError("Nicht gefunden", 404);
    return row;
  };
  switch (def.model) {
    case "owner": if (data.share != null) await checkOwnerSum(p.tenantId, String((await current()).unitId), Number(data.share), id); break;
    case "renter": case "rentComponent": case "contract": checkOrder(def.model, { ...(await current()), ...data }); break;
    case "rentAdjustment": {
      const cur = await current();
      if (cur.applied) throw new ApiWriteError("Die Mietanpassung ist schon angewendet", 409);
      if (cur.type === "ZUSTIMMUNG" && cur.status !== "ENTWURF") throw new ApiWriteError("Die Mieterhöhung ist schon angefragt oder beantwortet", 409);
      break;
    }
    case "leaseOccupancy": if (data.validFrom) {
      const cur = await current();
      if (await db.leaseOccupancy.findFirst({ where: { leaseId: cur.leaseId, validFrom: data.validFrom, id: { not: id } }, select: { id: true } })) throw new ApiWriteError("validFrom: für diesen Tag gibt es schon einen Eintrag", 409);
    } break;
    case "measureCost":
      if ((data.date || data.amount != null) && (await current()).paymentId) throw new ApiWriteError("date, amount: ergeben sich aus dem Umsatz", 400);
      break;
    case "unitMeasure": {
      const next = { ...(await current()), ...data };
      if (next.tax !== "VERTEILT") next.spreadYears = data.spreadYears = null;
      const err = measureError(next as Parameters<typeof measureError>[0]);
      if (err) throw new ApiWriteError(err, 400);
      break;
    }
    case "reserve": case "agendaItem": break;
    case "resolution": {
      const cur = await current();
      for (const [k, m] of [["subcommunityId", "subcommunity"], ["meetingId", "meeting"]] as const)
        if (data[k] && !(await db[m].findFirst({ where: { id: data[k], propertyId: cur.propertyId, tenantId: p.tenantId }, select: { id: true } }))) throw new ApiWriteError(`${k}: gehört zu einem anderen Objekt`, 400);
      break;
    }
    case "user": await patchUser(p, id, data); break;
  }
  void entity;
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
  if (def.special === "cost") body = splitKeys(body);
  onlyKnown(def, body ?? {}, "update");
  const { out: raw, customData } = normalize(withoutExtras(def, body), !!def.custom);
  // leere Werte setzt clearFields; durch das Schema würden Zahlen zu 0
  const required = (k: string) => { const f = modelOf(modelName(def))?.fields.find((x) => x.name === k); return !!f?.isRequired && f.type === "String" && f.kind !== "enum"; };
  const out = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !(isEmpty(v) && !required(k))));
  if (def.special === "cost") await typeFromAccount(p.tenantId, out);
  // Teil-Update (#111): nur gesendete Felder prüfen und ändern
  const data = Object.fromEntries(Object.entries(parse(partialOf(def.update), out)).filter(([k]) => k in out));
  sanitizeHtmlFields(entity, data);
  clearFields(def, body ?? {}, data);
  if (def.extra?.features && "features" in (body ?? {})) {
    const cur = await db[def.model].findFirst({ where: { id, tenantId: p.tenantId }, select: { features: true } });
    if (!cur) throw new ApiWriteError("Nicht gefunden", 404);
    data.features = body.features === null ? {} : mergeFeatures(cur.features, body.features);
  }
  await checkRelations(p.tenantId, def.relations, data);
  await checkBeforeUpdate(p, entity, def, id, data);
  if (def.special === "costAccount" && "number" in data) await accountNumberFree(p.tenantId, data.number as number | null, id);
  const before = def.special === "cost"
    ? await db.costEntry.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, propertyId: true, method: true, keyId: true, method2: true, key2Id: true, share1Pct: true, s35aKind: true } })
    : null;
  if (def.special === "cost" && !before) throw new ApiWriteError("Nicht gefunden", 404);
  if (def.special === "cost" && usesKeys(body ?? {})) Object.assign(data, await costKeys(p.tenantId, String(data.propertyId ?? before.propertyId), data.method, body, before));
  // neuer Schlüssel ersetzt auch den eigenen und den zweiten
  else if (def.special === "cost" && data.method) Object.assign(data, { keyId: null, method2: null, key2Id: null, share1Pct: null });
  if (before) {
    if (data.s35aKind === null) data.s35aAmount = null;
    if (data.s35aAmount != null && !(data.s35aKind ?? before.s35aKind)) throw new ApiWriteError("s35aAmount: nur mit s35aKind", 400);
    await checkCostPayment(p.tenantId, data.paymentId, id);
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
  let shares: { unitId: string; leaseId?: string | null; value: number }[] | null = null;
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
  const people = def.special === "appointment" ? await appointmentPeople(p.tenantId, body ?? {}, "set") : {};
  if (!Object.keys(data).length && !customData && !shares && !Object.keys(people).length) throw new ApiWriteError("Keine Felder zum Ändern", 400);
  if (Object.keys(data).length || customData) {
    const res = await db[def.model].updateMany({
      where: { id, tenantId: p.tenantId },
      data: { ...data, ...(customData ? { custom: customData } : {}) },
    });
    if (res.count === 0) throw new ApiWriteError("Nicht gefunden", 404);
  }
  if (Object.keys(people).length) {
    if (!(await db.appointment.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true } }))) throw new ApiWriteError("Nicht gefunden", 404);
    await db.appointment.update({ where: { id }, data: people });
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
  if (def.special === "costAccount" && data.costType) {
    await db.$transaction([
      db.costEntry.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { type: data.costType } }),
      db.expenseRule.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { costType: data.costType } }),
      db.expenseRulePart.updateMany({ where: { tenantId: p.tenantId, accountId: id }, data: { costType: data.costType } }),
    ]);
  }
  const changed = [...Object.keys(data), ...(customData ? ["custom"] : []), ...(shares ? ["unitShares"] : []), ...Object.keys(people)];
  await audit(actorOf(p), "UPDATE", def.model[0].toUpperCase() + def.model.slice(1), id, `API: ${changed.join(", ")}`);
  return { id, updated: 1 };
}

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
  return raw.map((x) => ({ unitId: String((x as Record<string, unknown>)?.unitId ?? ""), value: Number((x as Record<string, unknown>)?.value), ...((x as Record<string, unknown>)?.leaseId ? { leaseId: String((x as Record<string, unknown>).leaseId) } : {}) }));
}

const PAYMENT_FIELDS = ["chargeId", "contractId", "note", "documentIds"];

/** Zahlung zuordnen, lösen (chargeId null), Notiz und Belege setzen wie in der Oberfläche (#131). */
async function patchPayment(p: ApiPrincipal, id: string, body: Record<string, unknown>) {
  const other = Object.keys(body).find((k) => !PAYMENT_FIELDS.includes(k));
  if (other) throw new ApiWriteError(`${other}: nicht änderbar (nur ${PAYMENT_FIELDS.join(", ")}; Teilbetrag über split_payment)`, 400);
  if (!Object.keys(body).length) throw new ApiWriteError("Keine Felder zum Ändern", 400);
  if ("documentIds" in body && !Array.isArray(body.documentIds)) throw new ApiWriteError("documentIds: Array erwartet", 400);
  if ("contractId" in body) {
    const contractId = body.contractId ? String(body.contractId) : null;
    if (contractId && !(await db.contract.findFirst({ where: { id: contractId, tenantId: p.tenantId }, select: { id: true } }))) throw new ApiWriteError("contractId: nicht gefunden", 400);
    const n = await db.payment.updateMany({ where: { id, tenantId: p.tenantId }, data: { contractId } });
    if (!n.count) throw new ApiWriteError("Buchung nicht gefunden", 404);
    if (Object.keys(body).length === 1) {
      await audit(actorOf(p), "UPDATE", "Payment", id, "API: contractId");
      return { id, updated: 1 };
    }
  }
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
  onlyKnown(REGISTRY.ticket, body, "update");
  const { out: raw } = normalize(body, false);
  const out = Object.fromEntries(Object.entries(raw).filter(([k, v]) => !isEmpty(v) || k === "title"));
  const parsed = parse(partialOf(S.ticketUpdateSchema), out);
  const data = Object.fromEntries(Object.entries(parsed).filter(([k]) => k in out && k !== "reporterMessage"));
  if ("visitAt" in body && !data.visitAt) data.visitAt = null;
  clearFields(REGISTRY.ticket, body, data);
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
