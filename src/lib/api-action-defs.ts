import { prisma } from "@/lib/prisma";
import type { ApiPrincipal } from "@/lib/api-auth";
import { ApiWriteError } from "@/lib/api-error";
import {
  as, day, file, files, flag, form, int, isBlank, json, month, num, pick, raw, ref, refs, rowsOf, state, text, texts, toFile, toNumber, YEAR,
  type ActionOp, type Merge, type Param,
} from "@/lib/api-actions";
import { COST_TYPES, DEFAULT_METHODS } from "@/lib/cost-account";
import { CURRENCIES } from "@/lib/currency";
import { GREETING_STYLES } from "@/lib/greeting";
import { textToHtml } from "@/lib/mail-html";
import { NOTIFY_KINDS } from "@/lib/notify-kinds";
import { PARTNER_ENTRY_TYPES } from "@/lib/partners";
import { LOCATIONS } from "@/lib/rent-index";
import { DOCUMENT_CATEGORIES } from "@/lib/schemas";
import { RATINGS } from "@/lib/tenant-change";
import { threadWhere } from "@/lib/threads";

// Alle Aktionen der Oberfläche, die kein einfaches Anlegen/Ändern/Löschen sind, als Operationen für REST/MCP.
// Neue Server Action? Hier eintragen oder in api-coverage.test.ts begründet ausnehmen.

type Row = Record<string, unknown>;
const review = () => import("@/server/actions/payment-review");
const partners = () => import("@/server/actions/partners");
const stmt = () => import("@/server/actions/statement-actions");
const keys = () => import("@/server/actions/allocation-keys");
const rules = () => import("@/server/actions/expense-rules");
const area = () => import("@/server/actions/area");
const costs = () => import("@/server/actions/costs");
const costAccounts = () => import("@/server/actions/cost-accounts");
const niche = () => import("@/server/actions/niche");
const leases = () => import("@/server/actions/leases");
const finances = () => import("@/server/actions/finances");
const change = () => import("@/server/actions/tenant-change");
const letters = () => import("@/server/actions/letters");
const email = () => import("@/server/actions/email");
const inbound = () => import("@/server/actions/inbound");
const unitFile = () => import("@/server/actions/unit-file");
const rentIndex = () => import("@/server/actions/rent-index");
const obligations = () => import("@/server/actions/weg-obligations");
const banking = () => import("@/server/actions/banking");
const reminders = () => import("@/server/actions/reminders");
const imports = () => import("@/server/actions/imports");
const notes = () => import("@/server/actions/notifications");
const config = () => import("@/server/actions/config");
const branding = () => import("@/server/actions/branding");

const bad = (n: string, msg: string) => new ApiWriteError(`${n}: ${msg}`, 400);
const str = (v: unknown) => (v == null ? "" : String(v));
/** Datensatz löschen; dass es ihn gibt, prüft der Parameter. */
const del = (model: string, description: string, run: ActionOp["run"], adminOnly = false): ActionOp => ({ description, params: { id: ref(model) }, required: ["id"], adminOnly, run });

const ACCOUNT_HINT = "Konto: type:<Kostenart> (Standardkonto) oder acc:<cost-account-ID>";
const account = (hint = ACCOUNT_HINT): Param => ({
  ...text(hint),
  encode: (v, n) => {
    const x = str(v).trim();
    const type = x.startsWith("type:") ? x.slice(5) : (COST_TYPES as readonly string[]).includes(x) ? x : null;
    if (type != null ? !(COST_TYPES as readonly string[]).includes(type) : !/^acc:.+/.test(x)) throw bad(n, `${ACCOUNT_HINT}; Kostenarten: ${COST_TYPES.join(", ")}`);
    return [type ? `type:${type}` : x];
  },
});
const METHOD_HINT = `${DEFAULT_METHODS.join(" | ")} | KEY:<allocation-key-ID>`;
const method = (hint = "", own = true): Param => ({
  ...text(own ? METHOD_HINT + (hint && `, ${hint}`) : DEFAULT_METHODS.join(" | ") + (hint && `, ${hint}`)),
  encode: (v, n) => {
    if (!(DEFAULT_METHODS as readonly string[]).includes(String(v)) && !(own && /^KEY:.+/.test(String(v)))) throw bad(n, `eines von ${own ? METHOD_HINT : DEFAULT_METHODS.join(", ")}`);
    return [String(v)];
  },
});
const share1Pct = int("Anteil des ersten Schlüssels in % (Standard 50)", 0, 100);
const keyOf = (r: Row, m: "method" | "method2", id: "keyId" | "key2Id") => (r[m] === "KEY" ? `KEY:${r[id]}` : r[m]);

const by = (k: string) => (a: Row) => a[k];
const PDF_ONLY = { model: "Document", ids: by("documentIds"), where: { mime: "application/pdf" }, error: "documentIds: Anlagen eines Briefs müssen PDF sein" };
const CHANGE_TASK = { model: "Task", ids: by("id"), where: { changeId: { not: null } }, error: "Aufgabe gehört zu keinem Mieterwechsel (update_record task verwenden)" };
const PLANNED = (model: string) => [{ model, ids: by("id"), where: { status: "GEPLANT" }, error: "ist nicht geplant" }];

const FLAG = { flag: flag("zugleich „Zur Prüfung“ vormerken"), flagNote: text("Grund der Prüfung"), flagDue: day("Wiedervorlage") };
/** Versandweg eines Briefs; ohne provider entsteht nur das PDF. */
const SHIP = {
  provider: pick(["PINGEN", "EPOST"], "per Post versenden (kostenpflichtig); ohne nur PDF"),
  mode: pick(["standard", "fast", "registered"], "Versandart (fast nur PINGEN)"), color: flag("Farbdruck", "on"), duplex: flag("beidseitig", "on"),
};
const WG = {
  leaseId: ref("Lease"), name: text("Wohnungsgeber (Standard: Eigentümer)"), address: text("Anschrift des Wohnungsgebers"), place: text("Ort"), signedOn: text("Datum wie im Dokument"),
  signature: text("Unterschrift als JPEG-data-URL"),
};
const DUNNING = { chargeId: ref("Charge") };
const PROPERTY_YEAR = { propertyId: ref("Property"), year: YEAR };
const htmlOf = (v: unknown) => (/<[a-z][^>]*>/i.test(str(v)) ? str(v) : textToHtml(str(v)));
const BODY = { ...text("Text oder HTML; Platzhalter der Vorlagen möglich"), encode: (v: unknown) => [htmlOf(v)] };
const mail = { toAddress: text("Empfänger (kommagetrennt)"), cc: text(), bcc: text(), subject: text(), body: as(BODY, "html"), documentIds: refs("Document", "Anhänge (Dokument-IDs)") };
const letterFields = {
  recipient: text("Anschrift, Zeilen durch Zeilenumbruch getrennt"), subject: text(), body: BODY, place: text("Ort der Datumszeile"), date: text("Datum wie im Brief"), documentIds: refs("Document", "Anlagen (Dokument-IDs)"),
  draft: flag("nur Entwurf ohne PDF und Versand"),
};

/** Zeile „Konto, Ort, Betrag“ der Kostenbuchung in die Schreibweise des Formulars. */
const place = (r: Row, n: string) => {
  const set = (["unitId", "propertyId"] as const).filter((k) => !isBlank(r[k]));
  if (!set.length) throw bad(n, "propertyId oder unitId erforderlich");
  return `${{ unitId: "u", propertyId: "p" }[set[0]]}:${r[set[0]]}`;
};
const amountOf = (v: unknown, n: string) => Math.round(toNumber(v, n) * 100) / 100;
const own = async (model: "propertyPartner" | "document" | "charge", p: ApiPrincipal, id: string, select: Row) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((await (prisma as any)[model].findFirst({ where: { id, tenantId: p.tenantId }, select })) ?? null) as Row | null;

const AUTO_OPEN = { reviewedAt: null, skippedAt: null, flaggedAt: null, autoAssigned: true, expectedAmount: null };
const REVIEW: Record<string, ActionOp> = {
  review_done: { description: "Umsatz als geprüft bestätigen, ohne die Zuordnung zu ändern.", params: { paymentId: ref("Payment"), note: text("Notiz am Umsatz"), ...FLAG }, required: ["paymentId"], must: [{ model: "Payment", ids: by("paymentId"), where: { reviewedAt: null }, error: "Umsatz ist schon erledigt; Notiz ändern: update_record payment, vormerken: review_flag" }], run: form(review, "reviewDone") },
  review_confirm_auto: {
    description: "Automatisch zugeordnete Umsätze gesammelt bestätigen: paymentIds oder all = true.",
    params: { paymentIds: as(refs("Payment"), "id"), all: flag("alle automatisch zugeordneten") }, oneOf: [["paymentIds", "all"]],
    must: [{ model: "Payment", ids: by("paymentIds"), where: AUTO_OPEN, error: "Nur automatisch zugeordnete, noch offene Umsätze ohne abweichenden Betrag" }],
    run: async (fd, a, p) => {
      const count = await prisma.payment.count({ where: { tenantId: p.tenantId, ...AUTO_OPEN, ...(isBlank(a.all) ? { id: { in: fd.getAll("id").map(String) } } : {}) } });
      return { ...(await (await review()).confirmAutoAssigned(fd)), count };
    },
  },
  review_accept_amount: { description: "Abweichenden Betrag als neuen Normalbetrag der Ausgabenregel übernehmen und den Umsatz bestätigen.", params: { paymentId: ref("Payment") }, required: ["paymentId"], must: [{ model: "Payment", ids: by("paymentId"), where: { expectedAmount: { not: null } }, error: "Umsatz hat keinen abweichenden Betrag" }], run: form(review, "acceptNewAmount") },
  review_skip: { description: "Umsatz im Prüf-Assistenten überspringen; resume = true holt ihn zurück.", params: { paymentId: ref("Payment"), resume: flag("wieder aufnehmen") }, required: ["paymentId"], run: form(review, "reviewSkip") },
  review_flag: {
    description: "Umsatz „Zur Prüfung“ vormerken (Grund und Wiedervorlage) oder mit flag = false die Vormerkung aufheben.",
    params: { paymentId: ref("Payment"), flag: flag("Standard true", "1", "0"), flagNote: text("Grund"), flagDue: day("Wiedervorlage, sonst Standardfrist") }, required: ["paymentId"],
    prepare: ({ fd }) => { if (!fd.has("flag")) fd.set("flag", "1"); }, run: form(review, "reviewFlag"),
  },
  review_undo: { description: "Zuordnung eines Umsatzes vollständig lösen (Miete, Kosten, Gesellschafter, Umbuchung); er ist danach wieder offen.", params: { paymentId: ref("Payment") }, required: ["paymentId"], run: form(review, "reviewUndo") },
  review_rent: {
    description:
      "Eingang als Miete buchen: rows = [{chargeId, amount}] für vorhandene Sollstellungen oder [{month: JJJJ-MM, type: MIETE | NEBENKOSTEN, amount}] für einen Monat ohne Sollstellung (wird angelegt). Summe höchstens der Bankbetrag.",
    params: { paymentId: ref("Payment"), leaseId: ref("Lease"), areaAllocationId: ref("AreaAllocation", "ID (AreaAllocation): Teilfläche statt Vertrag"), rows: raw("[{chargeId | month + type, amount}]"), ...FLAG },
    required: ["paymentId", "rows"], oneOf: [["leaseId", "areaAllocationId"]],
    prepare: ({ a, fd }) => {
      const area = !isBlank(a.areaAllocationId);
      if (area) fd.set("leaseId", `area:${a.areaAllocationId}`);
      fd.set("rows", JSON.stringify(rowsOf(a.rows, "rows", ["chargeId", "month", "type", "amount"]).map((r) => {
        if (isBlank(r.chargeId) && !(/^\d{4}-(0[1-9]|1[0-2])$/.test(str(r.month)) && ["MIETE", "NEBENKOSTEN"].includes(str(r.type)))) throw bad("rows", "chargeId oder month (JJJJ-MM) mit type MIETE | NEBENKOSTEN");
        return { id: r.chargeId ?? `new:${r.month}:${r.type}`, amount: amountOf(r.amount, "rows.amount") };
      })));
    },
    run: form(review, "reviewRent"),
  },
  review_cost: {
    description:
      "Umsatz als Kosten buchen, auch geteilt: lines = [{account, propertyId | unitId, amount, measureId?}], bei einer Zeile gilt der Bankbetrag. Eingänge werden Gutschriften. Mit unitId trägt nur diese Wohnung die Kosten, mit measureId zählen sie zur Maßnahme. rule = Regel für künftige gleiche Umsätze anlegen.",
    params: {
      paymentId: ref("Payment"), lines: raw(`[{account, propertyId | unitId, amount, measureId?}]; ${ACCOUNT_HINT}`), keyMethod: method("nur bei einer Zeile", false),
      umlagefaehig: flag("nur bei einer Zeile; sonst laut Konto", "1", "0"), contractId: ref("Contract"), rule: flag("Regel anlegen"), ruleText: text("Verwendungszweck enthält (für die Regel)"), note: text("Notiz der Kostenposition"),
      documentId: as(ref("Document", "ID (Document): Rechnung zum Umsatz"), "invoiceId"), ...FLAG,
    },
    required: ["paymentId", "lines"], creates: ["CostEntry", "MeasureCost", "ExpenseRule"],
    prepare: ({ a, fd }) => {
      const rows = rowsOf(a.lines, "lines", ["account", "propertyId", "unitId", "amount", "measureId"]);
      if (!rows.length) throw bad("lines", "mindestens eine Zeile");
      fd.set("lines", JSON.stringify(rows.map((r) => ({
        account: account().encode(r.account, "lines.account")[0], place: place(r, "lines"), amount: rows.length === 1 && isBlank(r.amount) ? 0 : amountOf(r.amount, "lines.amount"), measureId: r.measureId ?? "",
      }))));
    },
    run: form(review, "reviewCost"),
  },
  review_partner: {
    description: "Umsatz einem Gesellschafter zuordnen (Einlage, Erstattung, Entnahme …) und bestätigen.",
    params: { paymentId: ref("Payment"), partnerId: ref("PropertyPartner"), type: pick(PARTNER_ENTRY_TYPES), note: text(), ...FLAG }, required: ["paymentId", "partnerId", "type"], creates: ["PartnerEntry"], run: form(review, "reviewPartner"),
  },
  review_transfer: { description: "Umsatz als Umbuchung zwischen eigenen Konten buchen; transferAccountId = Gegenkonto.", params: { paymentId: ref("Payment"), transferAccountId: ref("Account", "ID (Account): Gegenkonto"), ...FLAG }, required: ["paymentId", "transferAccountId"], run: form(review, "reviewTransfer") },
};

const PARTNERS: Record<string, ActionOp> = {
  save_partner: {
    description: "Gesellschafter/Miteigentümer eines Objekts anlegen oder mit id ändern (nur gesendete Felder). share in Prozent.",
    params: { id: ref("PropertyPartner"), propertyId: ref("Property"), personId: ref("Person"), share: num("Anteil in %"), validFrom: day(), validTo: day(), note: text() },
    required: ["propertyId", "personId", "share"], merge: { model: "PropertyPartner" }, creates: ["PropertyPartner"], run: state(partners, "savePartner"),
  },
  delete_partner: del("PropertyPartner", "Gesellschafter samt Buchungen löschen.", form(partners, "deletePartner")),
  add_partner_entry: {
    description: "Buchung auf dem Gesellschafterkonto ohne Bankumsatz. AUSLAGE mit costType legt zusätzlich die Kostenposition an. Mit Umsatz: review_partner.",
    params: { partnerId: ref("PropertyPartner"), type: pick(PARTNER_ENTRY_TYPES), amount: num("Betrag"), date: day(), note: text(), costType: pick(COST_TYPES, "bei AUSLAGE"), umlagefaehig: flag() },
    required: ["partnerId", "type", "amount", "date"], creates: ["PartnerEntry", "CostEntry"], run: state(partners, "addPartnerEntry"),
  },
  delete_partner_entry: del("PartnerEntry", "Buchung eines Gesellschafterkontos löschen.", form(partners, "deletePartnerEntry")),
  capital_call: { description: "Kapitalabruf: Betrag nach Anteilen als Forderung auf alle aktiven Gesellschafter eines Objekts verteilen.", params: { propertyId: ref("Property"), amount: num("Gesamtbetrag"), date: day(), note: text() }, required: ["propertyId", "amount", "date"], creates: ["PartnerEntry"], run: state(partners, "capitalCall") },
};

const STATEMENTS: Record<string, ActionOp> = {
  finalize_statement: { description: "Betriebskostenabrechnung festschreiben: der berechnete Stand wird eingefroren (Zeilen mit lineId über get_statement).", params: PROPERTY_YEAR, required: ["propertyId", "year"], creates: ["StatementRun"], run: state(stmt, "finalizeStatement") },
  unfinalize_statement: { description: "Festschreibung aufheben; gebuchte Sollstellungen und Zahlungen bleiben.", params: PROPERTY_YEAR, required: ["propertyId", "year"], run: state(stmt, "unfinalizeStatement") },
  book_statement_charges: { description: "Nachzahlungen der festgeschriebenen Abrechnung als Sollstellungen buchen.", params: PROPERTY_YEAR, required: ["propertyId", "year"], creates: ["Charge"], run: state(stmt, "bookStatementCharges") },
  email_statement: { description: "Einzelabrechnungen per E-Mail an die Mieter (schreibt fest).", params: { ...PROPERTY_YEAR }, required: ["propertyId", "year"], creates: ["EmailMessage"], run: state(stmt, "emailStatementToTenants") },
  letter_statement: { description: "Einzelabrechnungen als Briefe an die Mieter (schreibt fest), mit provider per Post.", params: { ...PROPERTY_YEAR, ...SHIP }, required: ["propertyId", "year"], creates: ["Letter"], run: state(letters, "letterStatementToTenants") },
  set_statement_delivery: { description: "Versand- und Zugangsdatum einer Einzelabrechnung setzen (maßgeblich für die Zahlungsfrist).", params: { lineId: ref("StatementRunLine"), deliveredAt: day("Zugang"), sentAt: day("Versand") }, required: ["lineId"], merge: { model: "StatementRunLine", where: (a) => ({ id: str(a.lineId) }) }, run: state(stmt, "setStatementDelivery") },
  settle_statement_credit: {
    description: "Guthaben einer Einzelabrechnung: VERRECHNET (mit offenen/nächsten Sollstellungen), AUSGEZAHLT (optional mit dem Bankumsatz paymentId) oder zurück auf OFFEN.",
    params: { lineId: ref("StatementRunLine"), mode: pick(["OFFEN", "VERRECHNET", "AUSGEZAHLT"]), date: day(), paymentId: ref("Payment") }, required: ["lineId", "mode"], run: state(stmt, "settleStatementCredit"),
  },
  adjust_statement_prepayment: {
    description: "Vorauszahlung nach der Abrechnung anpassen (§ 560 Abs. 4 BGB): neuer Monatsbetrag ab from (Monatserster), total oder getrennt heating und other.",
    params: { lineId: ref("StatementRunLine"), from: day("Monatserster"), total: num("Summe"), heating: num("Heizkosten"), other: num("übrige Nebenkosten") }, required: ["lineId", "from"], run: state(stmt, "adjustStatementPrepayment"),
  },
  save_allocation_key: {
    description: "Eigenen Verteilschlüssel eines Objekts anlegen oder mit id ändern. Werte je Einheit: add_key_value; Verwendung als method KEY:<id>.",
    params: { id: ref("AllocationKey"), propertyId: ref("Property"), name: text("Bezeichnung"), unitLabel: text("Maßeinheit"), decimals: int("Nachkommastellen", 0, 3) }, required: ["propertyId", "name"], merge: { model: "AllocationKey" }, creates: ["AllocationKey"], run: state(keys, "saveAllocationKey"),
  },
  delete_allocation_key: del("AllocationKey", "Eigenen Verteilschlüssel löschen; Kosten damit fallen auf die Wohnfläche zurück.", form(keys, "deleteAllocationKey")),
  add_key_value: { description: "Wert einer Einheit für einen eigenen Schlüssel ab validFrom; gleicher Tag ersetzt.", params: { keyId: ref("AllocationKey"), unitId: ref("Unit"), validFrom: day(), value: num("Wert"), note: text() }, required: ["keyId", "unitId", "validFrom", "value"], creates: ["AllocationKeyValue"], run: state(keys, "addKeyValue") },
  delete_key_value: del("AllocationKeyValue", "Wert eines eigenen Schlüssels löschen.", form(keys, "deleteKeyValue")),
  save_key_setting: {
    description: "Vorgabe des Objekts, nach welchem Schlüssel ein Konto umgelegt wird; reset = true entfernt sie.",
    params: { propertyId: ref("Property"), account: account(), method: method(), method2: method("zweiter Schlüssel"), share1Pct, reset: { ...flag("Vorgabe entfernen", "reset"), field: "intent" } }, required: ["propertyId", "account"], run: state(keys, "saveKeySetting"),
  },
  copy_costs_from_previous_year: { description: "Umlagefähige Kostenpositionen des Vorjahres übernehmen, soweit sie im Jahr fehlen.", params: PROPERTY_YEAR, required: ["propertyId", "year"], creates: ["CostEntry"], run: form(costs, "copyCostsFromPreviousYear") },
  save_cost_type_setting: {
    description: "Standardkonto einer Kostenart einstellen: Nummer, Name, umlagefähig, Schlüssel, § 35a. null = Standard; nur gesendete Felder ändern sich.",
    params: { type: pick(COST_TYPES), number: int("vierstellige Kontonummer", 1000, 9999), name: text(), umlagefaehig: flag("", "true", "false"), method: method("", false), method2: method("zweiter Schlüssel", false), share1Pct, s35aKind: pick(["DIENSTLEISTUNG", "HANDWERKER", "NONE"]), s35aPct: int("Arbeitskosten in %", 1, 100) },
    required: ["type"], merge: { model: "CostTypeSetting", where: (a) => ({ type: str(a.type) }), map: { s35aKind: (r) => r.s35aKind ?? (r.s35aPct === 0 ? "NONE" : null), s35aPct: (r) => r.s35aPct || null } }, run: state(costAccounts, "saveCostTypeSetting"),
  },
  import_cost_accounts: { description: "Kontenplan aus CSV übernehmen.", params: { file: file("CSV") }, required: ["file"], creates: ["CostAccount"], run: state(costAccounts, "importCostAccounts") },
  assign_cost_account: {
    description: "Mehrere Kostenpositionen auf ein Konto umbuchen.", params: { costIds: as(refs("CostEntry"), "ids"), account: account() }, required: ["costIds", "account"],
    prepare: async ({ p, fd }) => {
      const x = str(fd.get("account"));
      if (x.startsWith("acc:") && !(await prisma.costAccount.count({ where: { id: x.slice(4), tenantId: p.tenantId } }))) throw new ApiWriteError("account: nicht gefunden", 404);
    },
    run: form(costAccounts, "assignCostAccount"),
  },
  assign_account_by_note: { description: "Kostenpositionen, deren Notiz mit „Konto <Nummer> <Name>“ beginnt, dem Konto id zuordnen.", params: { id: ref("CostAccount") }, required: ["id"], run: state(costAccounts, "assignAccountByNote") },
  book_property_tax: { description: "Grundsteuer des Objekts als Kostenposition des Jahres buchen (vorhandene wird aktualisiert).", params: PROPERTY_YEAR, required: ["propertyId", "year"], creates: ["CostEntry"],
    prepare: async ({ p, a }) => { if (!(await prisma.propertyTax.count({ where: { tenantId: p.tenantId, propertyId: str(a.propertyId), messbetrag: { gt: 0 }, hebesatz: { gt: 0 } } }))) throw new ApiWriteError("Messbetrag und Hebesatz fehlen (property-tax)", 409); }, run: form(niche, "bookGrundsteuerAsCost") },
  book_insurance: { description: "Jahresprämie einer Versicherung als Kostenposition buchen.", params: { id: ref("Insurance"), year: YEAR }, required: ["id", "year"], creates: ["CostEntry"], run: form(niche, "bookInsuranceAsCost"),
    result: async ({ p, a, out }) => {
      const i = await prisma.insurance.findFirst({ where: { id: str(a.id), tenantId: p.tenantId }, select: { propertyId: true } });
      const c = i && (await prisma.costEntry.findFirst({ where: { tenantId: p.tenantId, propertyId: i.propertyId, year: Number(a.year), type: "VERSICHERUNG" }, select: { id: true, amount: true } }));
      if (!c) throw new ApiWriteError("Keine Prämie in diesem Jahr", 409);
      return { ...out, id: c.id, amount: c.amount };
    } },
};

const RULES: Record<string, ActionOp> = {
  save_expense_rule: {
    description:
      "Regel für wiederkehrende Ausgaben anlegen oder mit id ändern (nur gesendete Felder). Erkennung über matchIban, matchName und/oder matchText. method leer = Schlüssel laut Konto. parts = [{account, unitId?, amount}] teilt fest auf. provisional = Abschläge, Kosten erst mit book_annual_invoice.",
    params: {
      id: ref("ExpenseRule"), name: text(), propertyId: ref("Property"), account: account(), umlagefaehig: flag("", "true", "false"), provisional: flag("", "true", "false"), matchIban: text("IBAN"), matchName: text("Empfänger enthält"), matchText: text("Verwendungszweck enthält"),
      expectedAmount: num("erwarteter Betrag"), tolerancePct: int("Toleranz in %", 0, 100), contractId: ref("Contract"), active: flag("", "true", "false"), method: method(), method2: method("zweiter Schlüssel"), share1Pct, parts: raw("[{account, unitId?, amount}], [] = keine Aufteilung"),
    },
    required: ["name", "propertyId", "account"], creates: ["ExpenseRule"],
    merge: {
      model: "ExpenseRule",
      map: { account: (r) => (r.accountId ? `acc:${r.accountId}` : `type:${r.costType}`), method: (r) => (r.keyFromAccount ? null : keyOf(r, "method", "keyId")), method2: (r) => (r.keyFromAccount ? null : keyOf(r, "method2", "key2Id")) },
    },
    prepare: async ({ p, a, fd, row }) => {
      const parts = a.parts !== undefined
        ? rowsOf(a.parts ?? [], "parts", ["account", "unitId", "amount"]).map((r) => ({ account: account().encode(r.account, "parts.account")[0], unitId: r.unitId ?? "", amount: amountOf(r.amount, "parts.amount") }))
        : row ? (await prisma.expenseRulePart.findMany({ where: { ruleId: str(row.id), tenantId: p.tenantId }, orderBy: { position: "asc" } })).map((x) => ({ account: x.accountId ? `acc:${x.accountId}` : `type:${x.costType}`, unitId: x.unitId ?? "", amount: Number(x.amount) }))
        : [];
      fd.set("parts", JSON.stringify(parts.map((x) => ({ ...x, amount: String(x.amount) }))));
    },
    run: state(rules, "saveExpenseRule"),
  },
  delete_expense_rule: del("ExpenseRule", "Ausgabenregel löschen; gebuchte Kosten bleiben.", form(rules, "deleteExpenseRule")),
  apply_expense_rules: { description: "Alle Ausgabenregeln sofort auf offene Umsätze anwenden; info = Zahl der Zuordnungen.", params: {}, creates: ["CostEntry"], run: async () => (await rules()).applyExpenseRulesNow() },
  book_annual_invoice: { description: "Jahresrechnung zu einer Abschlagsregel als Kostenposition buchen.", params: { ruleId: ref("ExpenseRule"), year: YEAR, amount: num("Rechnungsbetrag"), note: text() }, required: ["ruleId", "year", "amount"], creates: ["CostEntry"], run: state(rules, "bookAnnualInvoice") },
};

const RENT: Record<string, ActionOp> = {
  adjust_component: { description: "Mietbestandteil ab einem Datum ändern: der bisherige endet am Vortag, der neue beginnt (Verlauf bleibt). amount 0 beendet ihn. Reine Korrektur: update_record component.", params: { id: ref("RentComponent"), amount: num("neuer Betrag"), effectiveDate: day() }, required: ["id", "amount", "effectiveDate"], creates: ["RentComponent"], run: state(leases, "adjustComponent"), result: ({ out }) => { const n = (out.created as Row | undefined)?.RentComponent as string[] | undefined; return { ...out, ...(n ? { id: n[0] } : {}) }; } },
  create_deposit_charges: { description: "Kaution als Sollstellungen in 1 bis 3 Raten anlegen (§ 551 BGB).", params: { leaseId: ref("Lease"), count: int("Raten", 1, 3) }, required: ["leaseId", "count"], creates: ["Charge"], run: state(leases, "createDepositCharges") },
  add_deposit_deduction: { description: "Abzug oder vorläufigen Einbehalt der Kautionsabrechnung erfassen.", params: { depositId: ref("Deposit"), kind: pick(["ABZUG", "EINBEHALT"]), label: text("Bezeichnung"), amount: num("Betrag") }, required: ["depositId", "kind", "label", "amount"], creates: ["DepositDeduction"], run: state(leases, "addDepositDeduction") },
  delete_deposit_deduction: del("DepositDeduction", "Abzug der Kautionsabrechnung löschen.", form(leases, "deleteDepositDeduction")),
  save_resident: {
    description: "Mitbewohner eines Vertrags anlegen oder mit id ändern: personId oder name. counted = in der Personenzahl mitzählen (Belegung wird nachgeführt).",
    params: { id: ref("LeaseResident"), leaseId: ref("Lease"), personId: ref("Person"), name: text(), moveIn: day(), moveOut: day(), note: text(), counted: as(flag("", "on"), "adjustPersons") }, required: ["leaseId"], merge: { model: "LeaseResident" }, creates: ["LeaseResident"], run: state(leases, "saveResident"),
  },
  delete_resident: del("LeaseResident", "Mitbewohner löschen; die Personenzahl wird nachgeführt.", form(leases, "deleteResident")),
  create_dunning: { description: "Nächste Mahnstufe zu einer Sollstellung anlegen, ohne Versand. PDF: get_file dunning.", params: DUNNING, required: ["chargeId"], creates: ["DunningNotice"], run: state(finances, "createDunning") },
  email_dunning: { description: "Zuletzt angelegte Mahnung per E-Mail an die Mieter senden.", params: DUNNING, required: ["chargeId"], creates: ["EmailMessage"], run: state(finances, "emailDunning") },
  letter_dunning: { description: "Zuletzt angelegte Mahnung als Brief, mit provider per Post.", params: { ...DUNNING, ...SHIP }, required: ["chargeId"], creates: ["Letter"], run: state(letters, "letterDunning") },
  save_area_allocation: {
    description: "Teilfläche im Flächenmodell anlegen oder mit id ändern (Fläche, m²-Preis, Vertrag oder Person, Zeitraum).",
    params: { id: ref("AreaAllocation"), propertyId: ref("Property"), leaseId: ref("Lease"), personId: ref("Person"), label: text(), area: num("m²"), pricePerSqm: num("Miete je m²"), outdoor: flag("Außenfläche", "true", "false"), from: day(), to: day() }, required: ["propertyId", "area", "from"], merge: { model: "AreaAllocation" }, creates: ["AreaAllocation"],
    run: async (fd) => (fd.get("id") ? (await area()).updateAreaAllocation({}, fd) : (await area()).createAreaAllocation({}, fd)),
  },
  delete_area_allocation: del("AreaAllocation", "Teilfläche löschen.", form(area, "deleteAreaAllocation")),
  request_rent_increase: {
    description: "Mieterhöhung (Status ENTWURF aus create_rent_increase) beim Mieter anfragen: per E-Mail oder Brief.",
    params: { id: ref("RentAdjustment"), channel: pick(["LETTER", "EMAIL"], "Standard EMAIL"), ...SHIP }, required: ["id"], creates: ["Letter", "EmailMessage"], run: state(letters, "requestRentIncrease"),
  },
  create_rent_index: {
    description: "Mietspiegel eines Orts anlegen: fields = Tabellenzeilen oder file = CSV (baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max). Neuer Stand: neu anlegen, alten löschen oder befristen.",
    params: { name: text(), city: text("Ort wie am Objekt"), validFrom: day(), validTo: day(), qualified: flag("qualifizierter Mietspiegel"), fields: raw(`[{yearFrom?, yearTo?, areaFrom?, areaTo?, location? (${LOCATIONS.join("|")}), low, mid, high}] in €/m²`), file: file("CSV") }, required: ["name", "city", "validFrom"], oneOf: [["fields", "file"]], creates: ["RentIndex"],
    prepare: ({ a, fd }) => {
      if (isBlank(a.fields)) return;
      const cols = ["yearFrom", "yearTo", "areaFrom", "areaTo", "location", "low", "mid", "high"];
      const rows = rowsOf(a.fields, "fields", cols).map((r) => cols.map((c) => (isBlank(r[c]) ? "" : c === "location" ? str(r[c]) : String(toNumber(r[c], `fields.${c}`)).replace(".", ","))).join(";"));
      fd.set("file", new File([["baujahr_von;baujahr_bis;flaeche_von;flaeche_bis;lage;min;mittel;max", ...rows].join("\n")], "mietspiegel.csv", { type: "text/csv" }));
    },
    run: state(rentIndex, "createRentIndex"),
  },
  delete_rent_index: del("RentIndex", "Mietspiegel löschen.", form(rentIndex, "deleteRentIndex")),
};

const CHANGE_MAP: Merge = { model: "TenantChange" };
const PROTOCOL_ROOMS = json(`[{name, items: [{part, rating: ${RATINGS.join("|")}, note?, ticketId?}]}]`, (v, n) => {
  for (const r of rowsOf(v, n, ["name", "items"])) {
    if (isBlank(r.name)) throw bad(n, "name fehlt");
    for (const i of rowsOf(r.items ?? [], `${n}.items`, ["part", "rating", "note", "ticketId"])) {
      if (isBlank(i.part)) throw bad(n, "part fehlt");
      if (!isBlank(i.rating) && !(RATINGS as readonly string[]).includes(str(i.rating))) throw bad(n, `rating: eines von ${RATINGS.join(", ")}`);
    }
  }
});
const CHANGE: Record<string, ActionOp> = {
  start_tenant_change: {
    description: "Mieterwechsel eines Vertrags starten: Kündigungstermin berechnen (oder noticeEnd), Checkliste anlegen; setEnd = Vertrag zugleich beenden.",
    params: { leaseId: ref("Lease"), noticeReceived: day("Zugang der Kündigung"), noticeEnd: day("Kündigungstermin"), moveOut: day("Auszug"), setEnd: flag("Vertragsende setzen"), note: text() }, required: ["leaseId"], creates: ["TenantChange"], run: state(change, "startTenantChange"),
  },
  update_tenant_change: { description: "Termine, neuen Vertrag oder Notiz eines Mieterwechsels ändern; Fälligkeiten der Checkliste ziehen nach.", params: { id: ref("TenantChange"), noticeReceived: day(), noticeEnd: day(), moveOut: day(), moveIn: day(), newLeaseId: ref("Lease"), note: text() }, required: ["id"], merge: CHANGE_MAP, run: state(change, "updateTenantChange") },
  close_tenant_change: { description: "Mieterwechsel abschließen; reopen = true öffnet ihn wieder.", params: { id: ref("TenantChange"), reopen: flag("wieder öffnen") }, required: ["id"], run: form(change, "closeTenantChange") },
  delete_tenant_change: del("TenantChange", "Mieterwechsel samt Checkliste löschen; Protokolle bleiben am Vertrag.", form(change, "deleteTenantChange")),
  toggle_change_task: { description: "Checklistenpunkt eines Mieterwechsels erledigen (done = true) oder wieder öffnen.", params: { id: ref("Task"), done: flag("", "1", "0") }, required: ["id", "done"], must: [CHANGE_TASK], run: form(change, "toggleChangeTask") },
  create_protocol: { description: "Übergabeprotokoll zu einem Mieterwechsel anlegen (Räume aus dem letzten Protokoll vorbelegt).", params: { changeId: ref("TenantChange"), kind: pick(["EINZUG", "AUSZUG"]) }, required: ["changeId", "kind"], creates: ["HandoverProtocol"],
    prepare: async ({ p, a }) => { if (a.kind === "EINZUG" && !(await prisma.tenantChange.count({ where: { id: str(a.changeId), tenantId: p.tenantId, newLeaseId: { not: null } } }))) throw new ApiWriteError("Am Mieterwechsel fehlt der neue Vertrag (update_tenant_change newLeaseId)", 409); },
    run: form(change, "createProtocol") },
  save_protocol: {
    description: "Übergabeprotokoll ausfüllen (nur gesendete Felder ändern sich; rooms und keys ersetzen die ganze Liste). Zählerstände werden als Ablesung gespeichert. finalize schließt ab und legt das PDF ab.",
    params: {
      id: ref("HandoverProtocol"), date: day(), rooms: PROTOCOL_ROOMS, keys: json("[{kind, number?, count?, returned?}]", (v, n) => void rowsOf(v, n, ["kind", "number", "count", "returned"])), meters: raw("[{meterId, value, photo?: {name, mime, contentBase64}}]"), participants: text("Anwesende"), newAddress: text("neue Anschrift des Mieters"), measures: text("vereinbarte Maßnahmen"),
      signTenant: text("Unterschrift Mieter, JPEG-data-URL"), signLandlord: text("Unterschrift Vermieter, JPEG-data-URL"), finalize: flag("abschließen"),
    },
    required: ["id", "date"], merge: { model: "HandoverProtocol", map: { meters: false, signTenant: false, signLandlord: false } }, creates: ["Document"],
    prepare: ({ a, fd, row }) => {
      // die Aktion speichert immer alle Zählerstände: bisherige mitgeben
      for (const m of (Array.isArray(row?.meters) ? row.meters : []) as Row[]) if (m.value != null) fd.set(`meter.${m.meterId}`, str(m.value));
      for (const m of rowsOf(a.meters ?? [], "meters", ["meterId", "value", "photo"])) {
        if (isBlank(m.meterId)) throw bad("meters", "meterId fehlt");
        if (m.value !== undefined) fd.set(`meter.${m.meterId}`, isBlank(m.value) ? "" : String(toNumber(m.value, "meters.value")));
        if (m.photo) fd.set(`meterPhoto.${m.meterId}`, toFile(m.photo, "meters.photo"));
      }
    },
    run: state(change, "saveProtocol"),
  },
  protocol_defect_ticket: { description: "Mangel aus einem Übergabeprotokoll als Ticket anlegen.", params: { id: ref("HandoverProtocol"), room: text("Raum"), part: text("Bauteil"), note: text() }, required: ["id", "room", "part"], run: async (_fd, a) => (await change()).defectToTicket(str(a.id), str(a.room), str(a.part), str(a.note)) },
  delete_protocol: del("HandoverProtocol", "Übergabeprotokoll löschen; ein abgelegtes PDF bleibt.", form(change, "deleteProtocol")),
  save_new_rent: { description: "Neue Miete für die Neuvermietung festlegen, optional mit Ausnahme von der Mietpreisbremse.", params: { id: ref("TenantChange"), newRentCold: num("Kaltmiete"), newRentBrake: flag("Mietpreisbremse gilt"), newRentExempt: pick(["MODERNISIERUNG", "NEUBAU"]) }, required: ["id"], merge: CHANGE_MAP, run: state(change, "saveNewRent") },
  apply_new_rent: { description: "Festgelegte neue Miete in den neuen Vertrag übernehmen.", params: { id: ref("TenantChange") }, required: ["id"], must: [{ model: "TenantChange", ids: by("id"), where: { newRentCold: { not: null }, newLease: { is: { adjustments: { none: {} } } } }, error: "Neue Miete (save_new_rent) und neuer Vertrag ohne Mietanpassungen nötig" }], run: form(change, "applyNewRent") },
};

const LETTERS: Record<string, ActionOp> = {
  create_letter: {
    description: "Brief erstellen: Platzhalter werden für personId gefüllt; mit provider per Post, mit draft nur Entwurf, sonst PDF.",
    params: { personId: ref("Person"), ...letterFields, autoGreeting: flag("Begrüßung als ersten Absatz einfügen", "on"), greetingStyle: pick(GREETING_STYLES), greetingCustom: text(), ...SHIP }, required: ["recipient", "subject", "body"], creates: ["Letter"], must: [PDF_ONLY], run: state(letters, "createLetter"),
  },
  update_letter: {
    description: "Noch nicht eingereichten Brief ändern (nur gesendete Felder); mit draft bleibt er Entwurf, mit provider geht er in den Versand.", params: { id: ref("Letter"), ...letterFields, ...SHIP }, required: ["id"], must: [PDF_ONLY],
    merge: { model: "Letter", map: { date: "letterDate", provider: false } },
    prepare: async ({ p, a, fd }) => {
      if (a.documentIds !== undefined) return;
      const l = await prisma.letter.findFirst({ where: { id: str(a.id), tenantId: p.tenantId }, select: { attachments: { select: { id: true } } } });
      for (const d of l?.attachments ?? []) fd.append("documentIds", d.id);
    },
    run: state(letters, "updateLetter"),
  },
  bulk_letter: { description: "Serienbrief an alle Mieter oder Eigentümer eines Objekts.", params: { propertyId: ref("Property"), audience: pick(["MIETER", "EIGENTUEMER"]), subject: text(), body: BODY, place: text(), date: text(), documentIds: refs("Document", "Anlagen"), autoGreeting: flag("", "on"), greetingStyle: pick(GREETING_STYLES), greetingCustom: text(), ...SHIP }, required: ["propertyId", "audience", "subject", "body"], creates: ["Letter"], must: [PDF_ONLY], run: state(letters, "bulkLetter") },
  send_letter: { description: "Vorhandenen Brief zum Versand geben (Postausgang; kostenpflichtig).", params: { id: ref("Letter"), ...SHIP }, required: ["id", "provider"], run: state(letters, "sendLetter") },
  send_letter_now: { description: "Geplanten Brief sofort einreichen.", params: { id: ref("Letter") }, required: ["id"], must: PLANNED("Letter"), run: form(letters, "sendLetterNow") },
  hold_letter: { description: "Geplanten Brief anhalten (zurück auf Entwurf).", params: { id: ref("Letter") }, required: ["id"], must: PLANNED("Letter"), run: form(letters, "holdLetter") },
  delete_letter: del("Letter", "Brief samt erzeugtem PDF löschen; ein schon eingereichter Versand wird damit nicht aufgehalten.", form(letters, "deleteLetter")),
  refresh_letters: { description: "Status und Sendungsnummern beim Anbieter abfragen.", params: {}, run: state(letters, "refreshLetters") },
  letter_wohnungsgeber: { description: "Wohnungsgeberbestätigung als Brief an den Mieter.", params: { ...WG, ...SHIP }, required: ["leaseId"], creates: ["Letter", "Document"], run: state(letters, "letterWohnungsgeber") },
  email_wohnungsgeber: { description: "Wohnungsgeberbestätigung per E-Mail an die Mieter.", params: WG, required: ["leaseId"], creates: ["EmailMessage", "Document"], run: state(email, "sendWohnungsgeber") },
  create_wohnungsgeber: {
    description: "Wohnungsgeberbestätigung als PDF erzeugen und in den Dokumenten ablegen.", params: WG, required: ["leaseId"], creates: ["Document"],
    run: async (fd, a) => {
      const r = await (await import("@/app/api/leases/[id]/wohnungsgeber/route")).POST(new Request("http://localhost/", { method: "POST", body: fd }), { params: Promise.resolve({ id: str(a.leaseId) }) });
      return r.ok ? {} : { error: r.status === 404 ? "Vertrag nicht gefunden" : await r.text() };
    },
  },
};

const hasThread: ActionOp["prepare"] = async ({ p, a }) => {
  const where = threadWhere(p.tenantId, str(a.key));
  if (!(await prisma.inboundEmail.count({ where })) && !(await prisma.emailMessage.count({ where }))) throw new ApiWriteError("key: Unterhaltung nicht gefunden", 404);
};
const MAIL: Record<string, ActionOp> = {
  create_email: {
    description: "E-Mail (Text oder HTML) in den Postausgang legen; Versand nach der eingestellten Verzögerung. draft = nur Entwurf. Antwort: replyKind + replyId halten die Unterhaltung zusammen. Sofort senden: send_email.",
    params: { ...mail, draft: { ...flag("nur Entwurf", "draft"), field: "intent" }, replyKind: pick(["in", "out"], "Antwort auf Eingang/Ausgang"), replyId: text("ID der InboundEmail bzw. EmailMessage") }, required: ["toAddress", "subject", "body"], creates: ["EmailMessage"], run: state(email, "createEmail"),
  },
  update_email: {
    description: "Entwurf oder fehlgeschlagene E-Mail ändern (nur gesendete Felder) und einplanen; draft = Entwurf lassen.", params: { id: ref("EmailMessage"), ...mail, draft: { ...flag("nicht einplanen", "draft"), field: "intent" } }, required: ["id"],
    merge: { model: "EmailMessage", map: { body: (r) => r.html ?? r.body } },
    prepare: async ({ p, a, fd }) => {
      const kept = await prisma.emailAttachment.findMany({ where: { emailId: str(a.id), email: { tenantId: p.tenantId } }, select: { documentId: true } });
      if (a.documentIds === undefined) for (const x of kept) fd.append("documentIds", x.documentId);
    },
    run: state(email, "updateEmail"),
  },
  send_email_now: { description: "Geplante, fehlgeschlagene oder als Entwurf liegende E-Mail sofort senden.", params: { id: ref("EmailMessage") }, required: ["id"], must: [{ model: "EmailMessage", ids: by("id"), where: { status: { in: ["ENTWURF", "GEPLANT", "FEHLER"] } }, error: "E-Mail ist schon gesendet" }], run: form(email, "sendEmail"), result: async ({ p, a, out }) => ({ ...out, ...((await prisma.emailMessage.findFirst({ where: { id: str(a.id), tenantId: p.tenantId }, select: { status: true, error: true } })) ?? {}) }) },
  hold_email: { description: "Geplante E-Mail anhalten (zurück auf Entwurf).", params: { id: ref("EmailMessage") }, required: ["id"], must: PLANNED("EmailMessage"), run: form(email, "holdEmail") },
  delete_email: del("EmailMessage", "E-Mail aus dem Postausgang bzw. den gesendeten löschen.", form(email, "deleteEmail")),
  bulk_email: { description: "Serien-E-Mail an alle Mieter oder Eigentümer eines Objekts mit Platzhaltern.", params: { propertyId: ref("Property"), audience: pick(["MIETER", "EIGENTUEMER"]), subject: text(), body: as(BODY, "html"), documentIds: refs("Document", "Anhänge") }, required: ["propertyId", "audience", "subject", "body"], creates: ["EmailMessage"], run: state(email, "bulkEmail") },
  sync_inbox: { description: "Posteingang (IMAP) jetzt abrufen.", params: {}, creates: ["InboundEmail"], run: state(inbound, "syncInbox") },
  set_inbound_flag: { description: "Eingegangene E-Mail als gelesen (read) oder erledigt (done) kennzeichnen; value = false hebt auf.", params: { id: ref("InboundEmail"), flag: pick(["read", "done"]), value: flag("Standard true", "true", "false") }, required: ["id", "flag"], run: form(inbound, "setInboundFlag") },
  set_thread_done: { description: "Ganze Unterhaltung erledigen; key = threadId der E-Mail.", params: { key: text("threadId"), value: flag("Standard true", "true", "false") }, required: ["key"], prepare: hasThread, run: form(inbound, "setThreadDone") },
  import_attachment: {
    description: "Anhang einer eingegangenen E-Mail als Dokument ablegen (E-Rechnungen werden ausgelesen). Anhänge: list_records inbound-email-attachment.",
    params: { attachmentId: ref("InboundEmailAttachment"), name: text("Dateiname"), category: pick(DOCUMENT_CATEGORIES), propertyId: ref("Property"), unitId: ref("Unit"), personId: ref("Person") }, required: ["attachmentId", "category"], creates: ["Document"],
    merge: { model: "InboundEmailAttachment", where: (a) => ({ id: str(a.attachmentId) }) }, run: state(inbound, "importInboundAttachment"),
  },
  delete_inbound_email: del("InboundEmail", "Eingegangene E-Mail löschen.", form(inbound, "deleteInboundEmail")),
  delete_thread: { description: "Ganze Unterhaltung löschen; key = threadId.", params: { key: as(text("threadId"), "id") }, required: ["key"], prepare: hasThread, run: form(inbound, "deleteThread") },
};

const DOCS: Record<string, ActionOp> = {
  upload_photos: {
    description: "Fotos oder mit kind = GRUNDRISS Grundrisse zu Wohnung (unitId) oder Objekt (propertyId) hochladen.",
    params: { unitId: ref("Unit"), propertyId: ref("Property"), files: files("Bilder bis 20 MB"), kind: pick(["FOTO", "GRUNDRISS"]), measureId: ref("UnitMeasure"), photoPhase: pick(["VORHER", "NACHHER"]), takenAt: day("Aufnahme"), photoRoom: text("Raum"), forListing: flag("für Inserat") }, required: ["files"], oneOf: [["unitId", "propertyId"]], creates: ["Document"], run: state(unitFile, "uploadUnitPhotos"),
  },
  add_measure_files: { description: "Fotos, Rechnungen oder Angebote an eine Maßnahme hängen.", params: { measureId: ref("UnitMeasure"), category: pick(["FOTO", "RECHNUNG", "ANGEBOT", "SONSTIGES"]), files: files(), photoPhase: pick(["VORHER", "NACHHER"]) }, required: ["measureId", "category", "files"], creates: ["Document"], run: state(unitFile, "addMeasureFiles") },
  update_photo: { description: "Foto als Titelbild setzen (cover) oder für das Inserat vormerken (listing). Raum, Phase und Aufnahmedatum: update_record document.", params: { id: ref("Document"), cover: flag("Titelbild"), listing: flag("", "1", "0") }, required: ["id"], prepare: async ({ p, a }) => { const d = await own("document", p, str(a.id), { category: true, unitId: true, propertyId: true });
      if (d?.category !== "FOTO") throw bad("id", "ist kein Foto");
      if (a.cover !== undefined && (!["true", "1"].includes(str(a.cover)) || !(d.unitId || d.propertyId))) throw bad("cover", "nur true, an einem Foto von Wohnung oder Objekt; ein anderes Titelbild ersetzt das bisherige"); }, run: form(unitFile, "updatePhoto") },
};

const WEG: Record<string, ActionOp> = {
  save_weg_obligation: {
    description: "Zahlungspflicht eines Eigentümers (Umlagen oder Rücklage) für einen Monat anlegen oder mit id ändern.",
    params: { id: ref("WegOwnerObligation"), propertyId: ref("Property"), ownerId: ref("Owner"), type: pick(["UMLAGEN", "RUECKLAGE"]), period: month(), dueDate: day(), amount: num("höchstens 2 Nachkommastellen") }, required: ["propertyId", "type", "period", "dueDate", "amount"], merge: { model: "WegOwnerObligation" }, creates: ["WegOwnerObligation"],
    prepare: async ({ p, a, fd, row }) => {
      if (!isBlank(a.ownerId)) return;
      const o = row ? await prisma.owner.findFirst({ where: { tenantId: p.tenantId, unitId: str(row.unitId), personId: str(row.personId) }, select: { id: true } }) : null;
      if (!o) throw bad("ownerId", "erforderlich");
      fd.set("ownerId", o.id);
    },
    run: state(obligations, "saveWegObligation"),
  },
  create_weg_obligations: {
    description: "Zahlungspflichten eines Eigentümers für mehrere Monate eines Jahres anlegen: Monatsbetrag und Fälligkeitstag je Art.",
    params: { propertyId: ref("Property"), ownerId: ref("Owner"), firstMonth: month(), lastMonth: month("gleiches Jahr"), umlagen: as(num("Umlagen je Monat"), "UMLAGEN"), umlagenDay: as(int("Fälligkeitstag", 1, 31), "UMLAGENDay"), ruecklage: as(num("Rücklage je Monat"), "RUECKLAGE"), ruecklageDay: as(int("Fälligkeitstag", 1, 31), "RUECKLAGEDay") },
    required: ["propertyId", "ownerId", "firstMonth", "lastMonth"], creates: ["WegOwnerObligation"], prepare: ({ fd }) => { for (const k of ["UMLAGEN", "UMLAGENDay", "RUECKLAGE", "RUECKLAGEDay"]) if (!fd.has(k)) fd.set(k, ""); }, run: state(obligations, "createWegObligations"),
  },
  delete_weg_obligation: del("WegOwnerObligation", "Zahlungspflicht löschen.", form(obligations, "deleteWegObligation")),
};

const SYSTEM: Record<string, ActionOp> = {
  seed_default_accounts: { description: "Standardkonten (Bank, Kaution, Rücklage) anlegen, soweit sie fehlen.", params: {}, creates: ["Account"], run: async () => (await finances()).seedDefaultAccounts() },
  sync_bank: { description: "Umsätze aller Bankverbindungen jetzt abrufen. Neu verbinden geht nur in der Oberfläche.", params: {}, creates: ["Payment"], run: async (fd) => (await banking()).syncAllBankLinks({}, fd) },
  generate_reminders: { description: "Aufgaben aus fälligen Fristen erzeugen (auslaufende Verträge, fällige Wartungen).", params: {}, creates: ["Task"], run: state(reminders, "generateReminders") },
  import_table: {
    description: "CSV importieren (person, property, unit, reading): mapping = {Feld: Spaltenindex ab 0}. Vorlage: get_file import-template.", params: { entity: pick(["person", "property", "unit", "reading"]), file: file("CSV"), mapping: json("{Feld: Spaltenindex}"), propertyId: ref("Property", "ID (Property): bei reading nur Zähler dieses Objekts") }, required: ["entity", "file", "mapping"], run: state(imports, "importMapped"),
  },
  save_import_preset: { description: "Spaltenzuordnung für spätere Importe speichern.", params: { entity: pick(["person", "property", "unit", "reading"]), name: text(), mapping: json("{Feld: Spaltenindex}") }, required: ["entity", "name", "mapping"], creates: ["ImportPreset"], run: state(imports, "saveImportPreset") },
  delete_import_preset: del("ImportPreset", "Gespeicherte Spaltenzuordnung löschen.", form(imports, "deleteImportPreset")),
  mark_notification_read: { description: "Eigene Benachrichtigung als gelesen kennzeichnen; ohne id alle.", params: { id: ref("Notification") }, run: async (fd) => (fd.get("id") ? (await notes()).markNotificationRead(fd) : (await notes()).markAllNotificationsRead()) },
  delete_notification: del("Notification", "Eigene Benachrichtigung löschen.", form(notes, "deleteNotification")),
};

/** Einstellungen: Parameter heißen wie die Felder von get_record settings, ausgelassene bleiben. */
const setting = (run: ActionOp["run"], description: string, params: Record<string, Param>, more: Partial<ActionOp> = {}): ActionOp => ({
  description: `${description} Nur gesendete Felder ändern sich; lesen mit get_record settings.`, params, adminOnly: true, merge: { model: "Tenant", where: (_a, p) => ({ id: p.tenantId }), }, ...more, run,
});
const probe = (description: string, run: ActionOp["run"], params: ActionOp["params"] = {}, required: string[] = []): ActionOp => ({ description, params, required, adminOnly: true, run });
const SETTINGS: Record<string, ActionOp> = {
  update_tenant_profile: setting(state(config, "updateTenantName"), "Name, Anschrift und Kontakt der Verwaltung.", { name: text(), address: text("einzeilig"), phone: text(), email: text() }),
  update_outbox_settings: setting(state(config, "updateOutboxConfig"), "Versandverzögerung des Postausgangs in Minuten, null = nur manuell.", { outboxDelayMin: int("Minuten, null = manuell", 0, 1440) }, { prepare: ({ fd }) => { if (isBlank(fd.get("outboxDelayMin"))) fd.set("manual", "on"); } }),
  update_partial_settings: setting(state(config, "updatePartialConfig"), "Automatische Verteilung von Teil- und Überzahlungen.", { partialAuto: flag("", "on"), partialNkFirst: as(flag("Nebenkosten zuerst", "NK"), "order"), partialArrearsFirst: flag("Rückstände zuerst", "on"), partialOverpayToNk: as(flag("Überzahlung als NK-Vorauszahlung", "NK"), "overpay") },
    { prepare: ({ fd, sent }) => { if (fd.get("partialAuto") !== "on" && sent.some((k) => k !== "partialAuto")) throw bad(sent.filter((k) => k !== "partialAuto").join(", "), "nur zusammen mit partialAuto = true"); } }),
  update_review_settings: setting(state(config, "updateReviewConfig"), "Wiedervorlage für Umsätze „Zur Prüfung“.", { flagDays: int("Tage", 1, 365) }),
  update_notify_settings: setting(state(config, "updateNotifyConfig"), "E-Mail-Benachrichtigungen an die Verwaltung.", { notifyEmail: as(texts(NOTIFY_KINDS.join(" | "), NOTIFY_KINDS), "kinds") }),
  update_greeting_settings: setting(state(config, "updateGreetingConfig"), "Begrüßung in Briefen und E-Mails.", { greetingStyle: pick(GREETING_STYLES), greetingCustom: text("eigene Form mit {anrede}, {vorname}, {nachname}") }),
  update_statement_settings: setting(state(config, "updateStatementDefaults"), "Vorgaben für Abrechnung, Sollstellungen und Briefkopf.", { heatingConsumptionPct: int("Verbrauchsanteil Heizung in %", 0, 100), splitRentCharges: flag("Kaltmiete und Nebenkosten getrennt", "on"), autoCharges: flag("Sollstellungen monatlich anlegen", "on"), paidPrepayments: flag("gezahlte statt vereinbarte Vorauszahlungen", "on"), statementTextDue: text("Text bei Nachzahlung"), statementTextCredit: text("Text bei Guthaben"), letterFooter: text("Pflichtangaben im Brieffuß"), letterHideSender: flag("Briefkopf weglassen", "on") }),
  update_currency: setting(state(config, "updateTenantCurrency"), "Währung des Mandanten; Beträge werden nicht umgerechnet.", { currency: pick(CURRENCIES), confirm: as(flag("Wechsel bestätigen", "on"), "confirmCurrency") }, { required: ["currency", "confirm"], prepare: ({ fd, row }) => fd.set("previousCurrency", str(row?.currency)) }),
  update_date_format: setting(state(config, "updateDateFormat"), "Datumsformat, null = Sprache der Oberfläche.", { dateFormat: pick(["de-DE", "en-GB", "en-US", "iso"]) }),
  update_imap_config: setting(state(config, "updateImapConfig"), "Posteingang (IMAP). imapPassword nur zum Ändern.", {
    imapHost: text(), imapPort: int("Port", 1, 65535), imapUser: text(), imapPassword: text("nur zum Ändern"), imapMailbox: text("Standard INBOX"), imapSecure: flag("TLS", "true", "false"), imapAutoSync: flag("automatisch abrufen", "on"), imapSyncIntervalMin: int("Minuten", 1, 10_000),
    imapAttachments: flag("Anhänge speichern", "on"), imapAttachMaxMb: int("MB je Anhang", 1, 1000),
  }),
  update_ocr_config: setting(state(config, "updateOcrConfig"), "Texterkennung.", { ocrUrl: text("eigener OCR-Dienst"), ocrLanguages: text("z. B. deu+eng"), ocrOnUpload: flag("beim Hochladen", "on") }),
  update_letter_config: setting(state(letters, "updateLetterConfig"), "Zugänge für den Briefversand (Pingen, E-POST). Je Aufruf ein Anbieter; pingenClientId bzw. epostVendorId null entfernt den Zugang. Geheimnisse nur zum Ändern senden.", {
    pingenClientId: text(), pingenClientSecret: text("nur zum Ändern"), pingenOrgId: text(), pingenStaging: flag("Testumgebung", "on"), letterAutoRefresh: flag("Status täglich abfragen", "on"), epostVendorId: text(), epostEkp: text("10-stellig"), epostPassword: text("nur zum Ändern"), epostSecret: text("nur zum Ändern"), epostTest: flag("Testmodus", "on"),
  }, {
    prepare: ({ fd, sent }) => {
      const pingen = sent.some((k) => k.startsWith("pingen") || k === "letterAutoRefresh"), epost = sent.some((k) => k.startsWith("epost"));
      if (pingen === epost) throw new ApiWriteError("Je Aufruf ein Anbieter: pingen… (mit letterAutoRefresh) oder epost…", 400);
      const id = pingen ? "pingenClientId" : "epostVendorId";
      if (!fd.get(id) && !sent.includes(id)) throw new ApiWriteError(`${id} erforderlich`, 400);
      fd.set("provider", pingen ? "PINGEN" : "EPOST");
    },
  }),
  test_smtp_config: probe("Verbindung zum Mailserver (SMTP) prüfen.", state(config, "testSmtpConfig")),
  test_imap_config: probe("Verbindung zum Posteingang (IMAP) prüfen.", state(config, "testImapConfig")),
  test_ai_config: probe("Verbindung zum KI-Anbieter prüfen.", state(config, "testAiConfig")),
  test_letter_config: probe("Zugang zum Briefanbieter prüfen.", state(letters, "testLetterConfig"), { provider: pick(["PINGEN", "EPOST"]) }, ["provider"]),
  update_branding: { description: "Akzentfarbe setzen, null = Standard.", params: { brandColor: text("#RRGGBB") }, adminOnly: true, prepare: ({ a, fd }) => { if (a.brandColor === undefined) throw bad("brandColor", "erforderlich (null = Standard)"); if (isBlank(a.brandColor)) fd.set("resetColor", "1"); }, run: state(branding, "updateBranding") },
  upload_logo: { description: "Logo der Verwaltung hochladen.", params: { file: as(file("Bild"), "logo") }, required: ["file"], adminOnly: true, run: state(branding, "uploadLogo") },
  remove_logo: { description: "Logo entfernen.", params: {}, adminOnly: true, run: async () => (await branding()).removeLogo() },
};

export const ACTION_OPS: Record<string, ActionOp> = { ...REVIEW, ...PARTNERS, ...STATEMENTS, ...RULES, ...RENT, ...CHANGE, ...LETTERS, ...MAIL, ...DOCS, ...WEG, ...SYSTEM, ...SETTINGS };
