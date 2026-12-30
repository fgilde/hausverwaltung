import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/auth", () => ({ auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }));

import { ACTION_OPS } from "@/lib/api-action-defs";
import { FILE_NAMES } from "@/lib/api-files";
import { BLOCKED_MODELS, HIDDEN, modelOf, PARENT, readableModels, scalarsOf } from "@/lib/api-model";
import { OPERATIONS } from "@/lib/api-ops";
import { buildWhere, describeReadable, LISTS, READ_ENTITIES } from "@/lib/api-read";
import { READ_OPS } from "@/lib/api-read-ops";
import { ENTITIES, listEntities, REGISTRY } from "@/lib/api-write";

// Hält REST/MCP und Oberfläche beieinander: neues Feld, neue Tabelle oder neue Server Action muss über die
// Schnittstelle gehen oder hier mit Grund ausgenommen werden.

/** Felder, die sich nicht direkt schreiben lassen: Vorgang, der sie setzt, bzw. Grund. "*" = ganze Tabelle. */
const NOT_WRITABLE: Record<string, Record<string, string>> = {
  Tenant: {
    aiProvider: "update_ai_config", aiBaseUrl: "update_ai_config", aiModel: "update_ai_config", smtpHost: "update_smtp_config", smtpPort: "update_smtp_config", smtpUser: "update_smtp_config",
    smtpFrom: "update_smtp_config", smtpSecure: "update_smtp_config", brandColor: "update_branding", notifyCursorAt: "intern", lastInboundSyncAt: "intern", letterAutoRefreshAt: "intern", autoChargesMonth: "intern", isDemo: "intern",
  },
  User: { superAdmin: "nur Instanz-Verwaltung", locale: "eigene Anzeige", sessionsRevokedAt: "intern", dashboardTiles: "eigene Anzeige" },
  Notification: { "*": "entsteht im System; mark_notification_read, delete_notification" },
  Property: { importRef: "Import" },
  Person: { importRef: "Import" },
  SubcommunityPlan: { "*": "economic-plan mit subcommunityId" },
  Unit: { subcommunityId: "assign_subcommunity_units" },
  Meter: { removedAt: "exchange_meter", replacesId: "exchange_meter" },
  InboundEmail: { "*": "Posteingang; set_inbound_flag, set_thread_done" },
  InboundEmailAttachment: { inboundEmailId: "Posteingang", mime: "Posteingang", size: "Posteingang", documentId: "import_attachment" },
  Note: { author: "Benutzer des Tokens" },
  RentIndex: { "*": "create_rent_index" },
  RentIndexField: { "*": "create_rent_index" },
  RentAdjustment: {
    applied: "apply_adjustment", status: "answer_rent_increase", receivedAt: "answer_rent_increase", requestedAt: "request_rent_increase", emailId: "request_rent_increase", letterId: "request_rent_increase",
    reason: "create_rent_increase", capBase: "create_rent_increase", notifiedAt: "intern",
  },
  DepositDeduction: { "*": "add_deposit_deduction" },
  Account: { balance: "Bankabruf", balanceAt: "Bankabruf" },
  BankConnector: { "*": "Zugang nur in der Oberfläche" },
  BankLink: { "*": "Verbinden nur in der Oberfläche; sync_bank" },
  Charge: { areaAllocationId: "run_charge_generation" },
  Payment: {
    reviewedAt: "review_done", skippedAt: "review_skip", flaggedAt: "review_flag", flagNote: "review_flag", flagDueAt: "review_flag", transferAccountId: "review_transfer", splitFromId: "split_payment",
    expenseRuleId: "apply_expense_rules", autoAssigned: "Bankabruf", expectedAmount: "review_accept_amount",
  },
  DunningNotice: { "*": "create_dunning, run_dunning" },
  AllocationKeyValue: { "*": "add_key_value" },
  PropertyKeySetting: { "*": "save_key_setting" },
  Task: { changeId: "start_tenant_change", phase: "start_tenant_change", itemKey: "start_tenant_change" },
  Ticket: { reporterId: "Mieterportal", timeSpentMin: "add_ticket_time" },
  TicketUpdate: { "*": "add_ticket_update" },
  Document: { coverPhoto: "update_photo", mime: "Datei", size: "Datei", eInvoice: "Datei", content: "Datei", contentAt: "Datei", ocrAt: "ocr_document" },
  Resolution: { number: "fortlaufend" },
  WegOwnerObligation: { unitId: "aus ownerId", unitLabel: "aus ownerId", personId: "aus ownerId", ownerName: "aus ownerId" },
  AuditLog: { "*": "Änderungsprotokoll" },
  Letter: {
    personId: "create_letter", fixedPdf: "intern", documentId: "intern", providerId: "Versand", options: "Versand", status: "Versand", statusText: "Versand", sentAt: "Versand", scheduledAt: "Versand",
    sentById: "Versand",
  },
  LetterStatusEvent: { "*": "refresh_letters" },
  EmailMessage: { html: "aus body", status: "Versand", error: "Versand", sentAt: "Versand", scheduledAt: "Versand", sentById: "Versand", messageId: "Versand", references: "Versand", threadId: "Versand" },
  EmailAttachment: { "*": "create_email" },
  ExpenseRule: { costType: "aus account", accountId: "aus account", keyFromAccount: "aus method", keyId: "aus method", key2Id: "aus method2" },
  ExpenseRulePart: { "*": "save_expense_rule parts" },
  CostUnitShare: { "*": "cost unitShares" },
  ImportPreset: { "*": "save_import_preset" },
  StatementRun: { "*": "finalize_statement" },
  StatementRunLine: { "*": "Abrechnungs-Operationen" },
  PartnerEntry: { "*": "add_partner_entry, review_partner" },
  TenantChange: { unitId: "aus dem Vertrag", oldLeaseId: "start_tenant_change", closedAt: "close_tenant_change" },
  HandoverProtocol: { changeId: "create_protocol", leaseId: "create_protocol", kind: "create_protocol", documentId: "save_protocol", finalizedAt: "save_protocol" },
  MeasureComment: { authorName: "Benutzer des Tokens" },
};

/** Server Actions ohne eigene Operation: abgedeckt durch Datensätze bzw. ältere Operationen, oder bewusst nur Oberfläche. */
const ACTIONS: Record<string, string> = {
  // bewusst nur in der Oberfläche
  ...Object.fromEntries(
    ["changePassword", "logout", "resetPassword", "createApiToken", "revokeApiToken", "deleteApiToken", "createCalendarFeed", "revokeCalendarFeed"].map((k) => [k, "Zugangsdaten"]),
  ),
  ...Object.fromEntries(["bankRedirectUrl", "saveBankConnector", "deleteBankConnector", "listBankAspsps", "startBankAuth", "deleteBankLink"].map((k) => [k, "Anmeldung bei der Bank"])),
  ...Object.fromEntries(["createTenant", "updateTenant", "switchTenant", "deleteTenant", "setupSystem", "analyzeMigration", "runMigrationAction"].map((k) => [k, "Instanz-Verwaltung"])),
  askAssistantAction: "KI-Assistent", explainStatement: "KI-Assistent", saveDashboardTiles: "eigene Anzeige", reportIssue: "Mieterportal",
  // andere Operationen
  updateAiConfig: "update_ai_config", updateSmtpConfig: "update_smtp_config", uploadDocument: "upload_document", ocrDocumentAction: "ocr_document", generateCharges: "run_charge_generation", importCamt: "import_camt",
  updatePaymentDetails: "payment, split_payment, assign_payment", linkPaymentToContract: "payment contractId", assignPaymentToPartner: "review_partner", markInboundRead: "set_inbound_flag", exchangeMeterAction: "exchange_meter",
  applyAdjustment: "apply_adjustment", answerRentIncreaseAction: "answer_rent_increase", addTicketComment: "add_ticket_update", addTicketTime: "add_ticket_time", advanceMaintenance: "advance_maintenance", toggleTask: "toggle_task",
  saveFeatures: "property/building/unit features", saveListingText: "unit listingText", updatePurchase: "property", setCostAmount: "cost", deletePhoto: "document",
};
/** create…, update…, delete…, save…, add…, upsert… eines Datensatzes → Entität */
const ENTITY_OF: Record<string, string> = {
  Occupancy: "occupancy", Component: "component", Adjustment: "adjustment", Reduction: "rent-reduction", Agenda: "agenda", ReserveTx: "reserve-transaction", LandParcel: "land-parcel", LandRegisterEntry: "land-register-entry",
  CustomFieldDef: "custom-field", MeasureCost: "measure-cost", MeasureComment: "measure-comment", CostAccount: "cost-account", CostBooking: "cost-booking", EconomicPlan: "economic-plan", PropertyTax: "property-tax",
};

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

describe("Felder", () => {
  const writable: Record<string, Set<string>> = {};
  const add = (model: string, fields: string[]) => fields.forEach((f) => (writable[model] ??= new Set()).add(f));
  for (const e of ENTITIES) {
    const d = listEntities(e)[0] as { fields: string[]; relations: string[]; extra?: object };
    add(cap(REGISTRY[e].model), [...d.fields, ...d.relations, ...Object.keys(d.extra ?? {})]);
  }
  for (const op of Object.values(ACTION_OPS)) if (op.merge) add(op.merge.model, Object.keys(op.params).map((k) => { const m = op.merge!.map?.[k]; return typeof m === "string" ? m : k; }));

  it.each(readableModels())("%s: jedes Feld schreibbar oder ausgenommen", (model) => {
    const gaps = scalarsOf(model, true).map((f) => f.name).filter((f) => !["id", "createdAt", "updatedAt"].includes(f) && !writable[model]?.has(f));
    const known = NOT_WRITABLE[model] ?? {};
    if (known["*"]) return expect(gaps.length).toBeGreaterThan(0);
    // beide Richtungen: neue Lücken und überholte Ausnahmen
    expect([...gaps].sort()).toEqual(Object.keys(known).sort());
  });

  it("Geheimes ist ausgeblendet", () => {
    const secret = /password|secret|token|Enc$|Hash$|storageKey|logoKey|privateKey|sessionId|accountUid|^sso/i;
    const open = Prisma.dmmf.datamodel.models.filter((m) => !BLOCKED_MODELS.includes(m.name)).flatMap((m) => m.fields.filter((f) => f.kind !== "object" && secret.test(f.name) && !HIDDEN[m.name]?.includes(f.name)).map((f) => `${m.name}.${f.name}`));
    expect(open).toEqual([]);
    for (const [m, fields] of Object.entries(HIDDEN)) for (const f of fields) expect(modelOf(m)?.fields.some((x) => x.name === f), `${m}.${f}`).toBe(true);
  });

  it("jede Tabelle ist auf den Mandanten begrenzt", () => {
    for (const m of readableModels()) if (m !== "Tenant" && !modelOf(m)!.fields.some((f) => f.name === "tenantId")) expect(PARENT[m], m).toBeTruthy();
    for (const [m, rel] of Object.entries(PARENT)) {
      const f = modelOf(m)!.fields.find((x) => x.name === rel);
      expect(f && modelOf(f.type)!.fields.some((x) => x.name === "tenantId"), `${m}.${rel}`).toBe(true);
    }
  });

  it("alle Kurzfilter und Zeiträume zeigen auf vorhandene Felder", () => {
    const p = { tenantId: "t1", role: "ADMIN" as const };
    const enumOf = (model: string) => { const f = modelOf(model)!.fields.find((x) => x.name === "status"); return f?.kind === "enum" ? Prisma.dmmf.datamodel.enums.find((e) => e.name === f.type)!.values[0].name : "x"; };
    const names = new Map(readableModels().map((m, i) => [describeReadable({ role: "ADMIN" })[i]?.entity, m]));
    expect(names.size).toBe(readableModels().length);
    for (const m of readableModels()) {
      for (const k of ["propertyId", "unitId", "leaseId", "personId", "accountId", "contractId", "status"]) {
        try { buildWhere(p, m, { [k]: k === "status" ? enumOf(m) : "x" }); } catch (e) { expect((e as Error).message, `${m} ${k}`).toMatch(/Filter gibt es bei/); }
      }
      try { buildWhere(p, m, { from: "2026-01-01" }); } catch (e) { expect((e as Error).message, m).toMatch(/hat kein Datum/); }
    }
  });
  it("alles Schreibbare ist lesbar", () => expect(ENTITIES.filter((e) => !READ_ENTITIES.includes(e))).toEqual([]));
});

describe("Server Actions", () => {
  const defs = readFileSync("src/lib/api-action-defs.ts", "utf8");
  const files = readdirSync("src/server/actions").filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const names = files.flatMap((f) => [...readFileSync(`src/server/actions/${f}`, "utf8").matchAll(/^export (?:async function|const) (\w+)/gm)].map((m) => m[1]));
  const covered = (n: string) => {
    if (n in ACTIONS || new RegExp(`\\b${n}\\b`).test(defs)) return true;
    const m = /^(?:create|update|delete|save|add|upsert)([A-Z]\w+)$/.exec(n);
    return !!m && ENTITIES.includes(ENTITY_OF[m[1]] ?? m[1].toLowerCase());
  };
  it("jede Aktion hat eine Operation, eine Entität oder eine begründete Ausnahme", () => {
    expect(names.length).toBeGreaterThan(150);
    expect(names.filter((n) => !covered(n))).toEqual([]);
  });
  it("keine überholten Ausnahmen", () => expect(Object.keys(ACTIONS).filter((n) => !names.includes(n))).toEqual([]));
});

describe("Operationen", () => {
  const all = { ...ACTION_OPS, ...READ_OPS };
  it("Namen sind eindeutig", () => expect(Object.keys(ACTION_OPS).filter((k) => k in READ_OPS)).toEqual([]));
  it("ältere Operationen werden nicht überschrieben", () => {
    const base = [...readFileSync("src/lib/api-ops.ts", "utf8").matchAll(/^ {2}(\w+): \{$/gm)].map((m) => m[1]);
    expect(base.length).toBeGreaterThan(20);
    expect(base.filter((k) => k in all)).toEqual([]);
    expect(Object.keys(OPERATIONS)).toHaveLength(base.length + Object.keys(all).length);
  });
  it.each(Object.entries(all))("%s verweist nur auf Vorhandenes", (_name, op) => {
    for (const k of [...(op.required ?? []), ...(op.oneOf ?? []).flat()]) expect(Object.keys(op.params)).toContain(k);
    for (const m of [...Object.values(op.params).flatMap((x) => x.ref ?? []), ...(op.creates ?? []), ...(op.must ?? []).map((x) => x.model)]) expect(modelOf(m), m).toBeTruthy();
    for (const [k, v] of Object.entries(op.merge?.map ?? {})) {
      expect(Object.keys(op.params)).toContain(k);
      if (typeof v === "string") expect(modelOf(op.merge!.model)!.fields.map((f) => f.name)).toContain(v);
    }
  });
});

it("REST-Routen und Beschreibung zu jeder Liste", () => {
  const spec = readFileSync("src/app/api/v1/openapi.json/route.ts", "utf8");
  for (const l of Object.keys(LISTS)) {
    expect(existsSync(`src/app/api/v1/${l}/route.ts`), l).toBe(true);
    expect(spec, l).toContain(`"/api/v1/${l}"`);
  }
  for (const r of ["statement", "portfolio-summary", "documents/{id}/text", "files", "files/{name}", "records/{entity}", "records/{entity}/{id}"]) expect(spec, r).toContain(`"/api/v1/${r}"`);
  expect(FILE_NAMES.length).toBeGreaterThan(15);
});
