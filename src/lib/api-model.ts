import { Prisma } from "@prisma/client";

// Datenmodell für REST/MCP: welche Tabellen und Felder nach außen dürfen. Alles Weitere (Listen, Einzelabruf,
// Filter, leerbare Felder) leitet sich daraus ab; neue Felder erscheinen von selbst, Geheimes muss hier stehen.

export type Field = Prisma.DMMF.Field;
const MODELS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const ENUMS = new Map(Prisma.dmmf.datamodel.enums.map((e) => [e.name, e.values.map((v) => v.name)]));

/** Nie über die Schnittstelle: Zugriffstoken und Anmeldeschritte. */
export const BLOCKED_MODELS = ["ApiToken", "BankAuthState"];

/** Geheimes und interne Ablagepfade; beim Mandanten zeigt `<feld>Set`, ob etwas hinterlegt ist. */
export const HIDDEN: Record<string, string[]> = {
  Tenant: ["aiApiKey", "smtpPassword", "imapPassword", "pingenClientSecretEnc", "epostPasswordEnc", "epostSecretEnc", "logoKey"],
  User: ["passwordHash", "ssoSub", "ssoSid", "calendarTokenHash"],
  InboundEmailAttachment: ["storageKey"],
  Document: ["storageKey"],
  BankConnector: ["privateKeyEnc"],
  BankLink: ["sessionId", "accountUid"],
};

/** Große Felder: nur im Einzelabruf, nicht in Listen. */
export const HEAVY: Record<string, string[]> = {
  Document: ["content"],
  StatementRun: ["snapshot"],
  HandoverProtocol: ["signTenant", "signLandlord"],
  EmailMessage: ["html"],
};

/** Rollen wie auf den Seiten der Oberfläche: Einstellungen nur Admin, Protokoll und Benutzer ab Verwalter. */
const ROLE_ONLY: Record<string, string[]> = {
  Tenant: ["ADMIN"],
  BankConnector: ["ADMIN"],
  AuditLog: ["ADMIN", "VERWALTER"],
  User: ["ADMIN", "VERWALTER"],
};

/** Tabellen ohne eigenen Mandanten: abgesichert über den übergeordneten Datensatz. */
export const PARENT: Record<string, string> = {
  InboundEmailAttachment: "inboundEmail", RentIndexField: "rentIndex", AllocationKeyValue: "key", LetterStatusEvent: "letter",
  EmailAttachment: "email", CostUnitShare: "costEntry", StatementRunLine: "run",
};

export const modelOf = (name: string) => MODELS.get(name);
export const enumValues = (type: string) => ENUMS.get(type);
export const isBlocked = (model: string) => BLOCKED_MODELS.includes(model);
export const roleMayRead = (model: string, role: string) => !isBlocked(model) && (!ROLE_ONLY[model] || ROLE_ONLY[model].includes(role));
export const delegateOf = (model: string) => model[0].toLowerCase() + model.slice(1);
export const kebab = (model: string) => model.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
export const readableModels = () => [...MODELS.keys()].filter((m) => !isBlocked(m));

/** Felder, die nach außen dürfen (ohne Mandant und Geheimes). */
export function scalarsOf(model: string, heavy = false): Field[] {
  const hidden = new Set([...(HIDDEN[model] ?? []), ...(heavy ? [] : (HEAVY[model] ?? [])), "tenantId"]);
  return (MODELS.get(model)?.fields ?? []).filter((f) => f.kind !== "object" && !hidden.has(f.name));
}

export const relationsOf = (model: string): Field[] =>
  (MODELS.get(model)?.fields ?? []).filter((f) => f.kind === "object" && f.name !== "tenant" && !isBlocked(f.type));

/** Darf das Feld laut Datenmodell leer sein? */
export const isOptional = (model: string, field: string) => {
  const f = MODELS.get(model)?.fields.find((x) => x.name === field);
  return !!f && f.kind !== "object" && !f.isRequired && !f.isList;
};

/** Mandantenbedingung; Tabellen ohne tenantId über den übergeordneten Datensatz. */
export function tenantWhere(model: string, tenantId: string): Record<string, unknown> {
  if (model === "Tenant") return { id: tenantId };
  return PARENT[model] ? { [PARENT[model]]: { tenantId } } : { tenantId };
}

/** Datenbankwert für JSON: Dezimalzahl als Zahl, Datum ohne Uhrzeit als JJJJ-MM-TT, sonst ISO. */
export function plain(v: unknown): unknown {
  if (v == null) return null;
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
  }
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "object") {
    if (typeof (v as { toNumber?: unknown }).toNumber === "function") return Number(v);
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, plain(x)]));
  }
  return typeof v === "bigint" ? Number(v) : v;
}
