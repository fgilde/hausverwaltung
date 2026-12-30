import { authenticateBearer, type ApiPrincipal } from "@/lib/api-auth";
import * as data from "@/lib/api-data";
import { apiCreate, apiUpdate, apiDelete, ENTITIES } from "@/lib/api-write";
import { findOperations, OPERATION_NAMES, runOperation } from "@/lib/api-ops";
import { describeEntities } from "@/lib/api-describe";
import { FILE_NAMES, fileName, fileResponse, listFiles } from "@/lib/api-files";
import { plain } from "@/lib/api-model";
import { getRecord, LIST_PARAMS, listParams, listRecords, READ_ENTITIES, readList } from "@/lib/api-read";
import { readStatement } from "@/lib/api-read-ops";
import { getDocumentText } from "@/lib/document-text";
import { documentFile } from "@/lib/document-file";

// MCP-Server (Model Context Protocol) über Streamable HTTP / JSON-RPC.
// Auth: Bearer-Token (persönlicher API-Token). Der Agent (Claude, ChatGPT,
// beliebiger MCP-Client) kann damit den Bestand lesen, verstehen und bearbeiten.
// Stateless: jede POST-Anfrage ist eigenständig, Antwort als application/json.

const PROTOCOL = "2024-11-05";

type Tool = {
  name: string;
  description: string;
  inputSchema: object;
  run: (p: ApiPrincipal, args: Record<string, unknown>) => Promise<unknown>;
};

const obj = (props: Record<string, object>, required: string[] = []) => ({
  type: "object",
  properties: props,
  required,
});
const str = { type: "string" };
const int = { type: "integer" };
const rec = { type: "object", additionalProperties: true };
const entityEnum = { type: "string", enum: ENTITIES };
const readEnum = { type: "string", enum: READ_ENTITIES };

const PAGE = 100;
/** Hinweise der Listen auf weitere Seiten, neben den Daten */
class Page {
  constructor(readonly rows: unknown[], readonly note: string | null) {}
}
const PARAM_TYPES: Record<string, object> = {
  filter: { type: "object", additionalProperties: true, description: "{Feld: Wert | Liste | null | {from,to} | {contains} | {not}}, auch über Beziehungen (\"lease.unit.label\")" },
  q: { type: "string", description: "Suchtext" }, fields: { type: "array", items: str, description: "nur diese Felder" }, sort: { type: "string", description: "Feld, absteigend mit -" },
  limit: { type: "integer", description: `Zeilen, Standard ${PAGE}` }, offset: int, from: { type: "string", description: "ab JJJJ-MM-TT" }, to: { type: "string", description: "bis einschließlich" }, year: int, pageSize: { type: "integer", description: `Zähler je Seite, Standard ${PAGE}` },
};
/** Liste mit Filtern und Seiten; `limit` ist bei Zählern die Zahl der Ablesungen je Zähler. */
const list = (name: string, description: string): Tool => ({
  name: `list_${name.replace(/-/g, "_")}`,
  description,
  inputSchema: obj(Object.fromEntries(listParams(name).map((k) => [k, name === "meters" && k === "limit" ? { type: "integer", description: "Ablesungen je Zähler" } : (PARAM_TYPES[k] ?? str)]))),
  run: async (p, a) => {
    const r = await readList(p, name, a, PAGE), end = r.offset + r.rows.length;
    return new Page(r.rows, end < r.total ? `${r.rows.length} von ${r.total} Treffern; weiter mit offset ${end}, oder mit Filtern eingrenzen.` : null);
  },
});

const TOOLS: Tool[] = [
  {
    name: "list_records",
    description:
      "Beliebige Tabelle lesen, auch solche ohne eigenes list_-Werkzeug (Notizen, Vorlagen, Kautionen, Belegungen, Mahnungen, Briefe, E-Mails, Posteingang, Regeln, Gesellschafterbuchungen, Mieterwechsel, Protokolle, Bankverbindungen, Änderungsprotokoll …). Namen, Felder und Beziehungen: list_entities. filter wie bei den Listen, include = Beziehungen mitlesen. Ergebnis {total, offset, limit, rows}.",
    inputSchema: obj({ entity: readEnum, ...Object.fromEntries(LIST_PARAMS.map((k) => [k, PARAM_TYPES[k] ?? str])), include: { type: "array", items: str } }, ["entity"]),
    run: (p, { entity, ...a }) => listRecords(p, String(entity), a),
  },
  {
    name: "get_record",
    description: "Einen Datensatz mit allen Feldern lesen, z. B. zur Kontrolle nach einer Änderung; include = Beziehungen mitlesen (Namen aus list_entities {entity}). Einstellungen: entity settings ohne id (Geheimnisse nur als gesetzt ja/nein).",
    inputSchema: obj({ entity: readEnum, id: str, include: { type: "array", items: str } }, ["entity"]),
    run: (p, a) => getRecord(p, String(a.entity), String(a.id ?? ""), a.include),
  },
  {
    name: "get_file",
    description: `PDF, Export oder Vorlage erzeugen (max. 10 MB; größere über GET /api/v1/files/{name}). Text kommt als text, sonst contentBase64. Dateien: ${listFiles().map((f) => `${f.name} {${Object.keys(f.params).map((k) => (f.required.includes(k) ? k : `${k}?`)).join(", ")}}`).join("; ")}.`,
    inputSchema: obj({ name: { type: "string", enum: FILE_NAMES }, args: rec }, ["name"]),
    run: async (p, a) => {
      const name = String(a.name), res = await fileResponse(p, name, (a.args as Record<string, unknown>) ?? {});
      const data = Buffer.from(await res.arrayBuffer()), mime = res.headers.get("content-type") ?? "application/octet-stream";
      if (data.length > 10 * 1024 * 1024) throw new Error(`Datei zu groß für MCP (${Math.round(data.length / 1048576)} MB): GET /api/v1/files/${name} verwenden`);
      const text = /^(text\/|application\/xml)/.test(mime) && !/windows-1252/.test(mime);
      return { name: fileName(res, name), mime, size: data.length, ...(text ? { text: data.toString("utf8") } : { contentBase64: data.toString("base64") }) };
    },
  },
  {
    name: "portfolio_summary",
    description: "Kennzahlen-Überblick: Objekte, Einheiten, Vermietung, Sollmiete/Monat, offene Posten, offene Tickets.",
    inputSchema: obj({}),
    run: (p) => data.portfolioSummary(p.tenantId),
  },
  list("properties", "Alle Objekte (Liegenschaften) mit Adresse, Verwaltungsart und Einheitenzahl."),
  {
    name: "get_property",
    description: "Ein Objekt mit Gebäuden, Einheiten (inkl. subcommunityId) und Untergemeinschaften (subcommunities: id, name, unitIds).",
    inputSchema: obj({ id: str }, ["id"]),
    run: (p, a) => data.getProperty(p.tenantId, String(a.id)),
  },
  list("units", "Alle Einheiten (Wohnungen/Gewerbe/Stellplätze) mit Objekt, Fläche und Zimmern."),
  list("persons", "Alle Personen/Kontakte (Mieter, Eigentümer, Interessenten, Handwerker …). Optional filtern: phone (Schreibweise egal, \"+49 151 2345678\" findet \"0151 2345678\") und/oder email (ohne Groß-/Kleinschreibung)."),
  list("leases", "Alle Mietverträge mit Objekt, Einheit, Mieter (personIds, tenants, renters mit Renter-ID zum Entfernen), Kaltmiete, Mietminderungen (reductions, ändern über entity rent-reduction), Mietanpassungen (adjustments: Staffel/Index/Mieterhöhung mit Datum, neuer Kaltmiete, angewendet ja/nein; anlegen über entity adjustment) und Laufzeit."),
  list("tickets", "Alle Instandhaltungs-/Schadens-Tickets mit Beschreibung, Status, Priorität, Objekt/Einheit (IDs + Bezeichnung), Zuständigkeit, Erstelldatum und Verlauf (updates: Datum, Autor, Status, Termin, Kommentar). Kommentar schreiben: run_operation add_ticket_update."),
  list("open-items", "Offene Posten (unbezahlte Sollstellungen) mit Betrag, Fälligkeit und Überfälligkeit."),
  list("owners", "Alle Eigentümer-Zuordnungen (Person je Einheit mit Anteil in Tausendstel) inkl. personId, unitId und propertyId."),
  list("meters", "Zähler (Strom/Wasser/Wärme …) mit unitId/propertyId (Haupt-/Allgemeinzähler: unitId null, nur propertyId), Einbauort (location), Schlagworten (tags), Funk-ID (radioId), Marktlokations-ID (marketLocationId), Eichfrist (calibratedUntil), letztem Stand und Ablesehistorie (readings mit reason/note, neueste zuerst). Zählerwechsel: active, installedAt, removedAt, replacesId/replacedById verknüpfen alten und neuen Zähler. Optional: meterId, since/until (YYYY-MM-DD), limit je Zähler. Wechsel erfassen: run_operation exchange_meter; Stände per Zählernummer/Funk-ID: run_operation record_readings."),
  list("costs", "Kostenpositionen (Betriebskosten, Grundlage von Abrechnung und Anlage V) mit Konto aus dem Kontenplan (accountId, account), Betrag, abziehbarem Anteil für die Anlage V (taxDeductible, null = voller Betrag), Schlüssel, Umlagefähigkeit, Untergemeinschaft, Einheitstypen, Verbrauchsanteil, CO2, externer Abrechnung, Notiz und Festanteilen (unitShares bei CUSTOM). Optional propertyId und year. Vor dem Anlegen prüfen, um Dubletten zu vermeiden."),
  {
    name: "get_statement",
    description:
      "Betriebskostenabrechnung eines Objekts und Abrechnungsjahres lesen: festgeschriebener Stand (run gesetzt, mit lineId, Versand, Zugang, Guthabenstatus und Vorschlag zur Vorauszahlung je Zeile), sonst live berechnet (run null). year = Jahr, in dem der Abrechnungszeitraum beginnt (Objekt-Feld billingStartMonth, z. B. 5 → year 2025 = 01.05.2025–30.04.2026). Je Einheit/Mietverhältnis umgelegte Kosten (mit items = true je Kostenposition samt Rechenweg, lang), Vorauszahlung und Saldo (>0 Guthaben, <0 Nachzahlung). Festschreiben, buchen, versenden: Operationen finalize_statement, book_statement_charges, email_statement, letter_statement; PDF: get_file statement.",
    inputSchema: obj({ propertyId: str, year: int, items: { type: "boolean" } }, ["propertyId", "year"]),
    run: async (p, a) => plain(await readStatement(p.tenantId, String(a.propertyId), Number(a.year), String(a.items) === "true")),
  },
  list("cost-bookings", "Einzelbuchungen einer Kostenposition (#204) mit Datum, Betrag, Text, verknüpfter Zahlung (paymentId) und externalId. Hat eine Position Buchungen, ist ihr Betrag deren Summe. Anlegen/Ändern/Löschen über create_record/update_record/delete_record mit entity cost-booking (Felder costEntryId, date, amount, text, paymentId, externalId; gleiche externalId legt nichts doppelt an)."),
  list("cost-accounts", "Eigener Kontenplan (#202): Konten mit Nummer, Bezeichnung, Kostenart (costType), aktiv und Anzahl zugeordneter Kostenpositionen. Kostenpositionen ohne accountId laufen auf dem Standardkonto ihrer Kostenart. Anlegen/Ändern über create_record/update_record mit entity cost-account; Kostenposition zuordnen über update_record entity cost mit accountId (die Kostenart folgt dem Konto, null löst die Zuordnung)."),
  list("accounts", "Alle Konten (Bank/Kaution/Rücklage) mit Saldo."),
  list("charges", "Alle Sollstellungen (Forderungen) mit Betrag, Fälligkeit und bereits gezahltem Betrag."),
  list("payments", "Zahlungen (Ein-/Ausgänge) mit Betrag, Datum, Konto, Verwendungszweck, Prüfstatus und Verknüpfungen, neueste zuerst. Filter from/to, propertyId, unitId, leaseId, personId, accountId, contractId; offene Zuordnungen: run_operation review_list."),
  list("documents", "Alle Dokumente (Verträge, Rechnungen, Protokolle, Abrechnungen, Teilungserklärung …) mit Kategorie, propertyId/unitId und E-Rechnungs-Daten. Optional q: Volltextsuche in Name und Textinhalt (auch nach Texterkennung), Treffer mit snippet."),
  {
    name: "get_document_text",
    description:
      "Text eines Dokuments lesen (nur lesen), z. B. Teilungserklärung mit Gemeinschaftsordnung (Kategorie TEILUNGSERKLAERUNG), Vertrag oder Protokoll. id aus list_documents. Liefert pages [{page, text}] aus dem Textlayer der PDF bzw. der Textdatei; gescannte PDFs ohne Textlayer liefern pages [] und einen Hinweis; Texterkennung mit run_operation ocr_document {id} (wenn eingerichtet), danach ocr: true (Text kann Erkennungsfehler enthalten). maxChars begrenzt die Gesamtlänge (truncated: true).",
    inputSchema: obj({ id: str, maxChars: int }, ["id"]),
    run: async (p, a) => {
      const r = await getDocumentText(p.tenantId, String(a.id), Number(a.maxChars) || undefined);
      if (!r) throw new Error("Dokument nicht gefunden");
      return r;
    },
  },
  {
    name: "get_document_content",
    description:
      "Datei eines Dokuments als Base64 laden (nur lesen, max. 10 MB), z. B. um eine gescannte PDF extern per OCR zu erkennen und mit run_operation replace_document_file zurückzuschreiben. Größere Dateien per GET /api/v1/documents/{id}/content.",
    inputSchema: obj({ id: str }, ["id"]),
    run: async (p, a) => {
      const f = await documentFile(p.tenantId, String(a.id));
      if (!f) throw new Error("Dokument nicht gefunden");
      if (f.data.length > 10 * 1024 * 1024) throw new Error(`Datei zu groß für MCP (${Math.round(f.data.length / 1048576)} MB): GET /api/v1/documents/${a.id}/content verwenden`);
      return { id: String(a.id), name: f.filename, mime: f.mime, size: f.data.length, contentBase64: f.data.toString("base64") };
    },
  },
  list("meetings", "Alle Eigentümerversammlungen mit Datum, Status, Ort, Anzahl TOPs und Beschlüsse."),
  list("resolutions", "Beschlusssammlung (§24 WEG): alle Beschlüsse je Objekt mit Nummer, Text, Ergebnis und Abstimmung."),
  list("economic-plans", "WEG-Wirtschaftspläne (§28) je Objekt/Jahr mit Gesamtbetrag und monatlichem Hausgeld."),
  list("reserves", "Erhaltungsrücklagen je Objekt mit aktuellem Saldo."),
  list("appointments", "Alle Termine (Besichtigung/Versammlung/Wartung/Frist) mit Start, Ende, Ort, Objekt, Teilnehmern (personIds) und Dokumenten (documentIds). Anlegen/Ändern mit entity appointment."),
  list("measures", "Maßnahmen der Haus- und Wohnungsakte (Instandhaltung, Modernisierung …) mit Kosten, Summe und Verlauf; unit null = am Haus. Optional propertyId oder unitId. Anlegen/Ändern mit entity measure {propertyId oder unitId, title, kind, startDate, endDate?, component?, contractorId?, ticketId?, tax (SOFORT|VERTEILT|HERSTELLUNG), spreadYears (2–5 bei VERTEILT), modernization, note}; Kosten mit entity measure-cost {measureId, date, amount, note?}, Verlauf mit measure-comment {measureId, date, text}."),
  list("tasks", "Alle Aufgaben/Wiedervorlagen mit Fälligkeit und Status."),
  list("contractors", "Alle Handwerker/Dienstleister mit Gewerk und Kontakt."),
  list("maintenance-contracts", "Alle Wartungsverträge mit Intervall, nächster Fälligkeit und Dienstleister."),
  list("contracts", "Alle Verträge mit Versorgern und Dienstleistern (Art, Kunden-/Vertragsnummer, IBAN, Betrag, Intervall, Laufzeit) und Zahl der zugeordneten Umsätze. Umsatz zuordnen: update_record payment mit contractId."),
  list("insurances", "Alle Versicherungen je Objekt mit Typ, Versicherer, Police und Jahresprämie."),
  list("property-taxes", "Grundsteuer je Objekt (Aktenzeichen, Messbetrag, Hebesatz, berechneter Jahresbetrag)."),
  {
    name: "create_task",
    description: "Neue Aufgabe/Wiedervorlage anlegen. dueDate optional als YYYY-MM-DD.",
    inputSchema: obj({ title: str, dueDate: str }, ["title"]),
    run: (p, a) => data.createTask(p.tenantId, { title: String(a.title), dueDate: a.dueDate ? String(a.dueDate) : undefined }),
  },
  {
    name: "list_entities",
    description:
      "Schema-Discovery: alle Entitäten mit Feldern; creatable = create_record möglich, updatable = update_record möglich, required = Pflichtfelder beim Anlegen. Mit entity: Typen, erlaubte Werte, leerbare Felder, Sonderfelder sowie Felder, Beziehungen (include) und Kurzfilter zum Lesen. Vor create_record/update_record aufrufen; unbekannte Felder werden abgelehnt.",
    inputSchema: obj({ entity: str }),
    run: async (p, a) => describeEntities(p, a.entity ? String(a.entity) : undefined),
  },
  {
    name: "create_record",
    description:
      "Beliebigen Datensatz anlegen (Objekt, Einheit, Person, Vertrag, Buchung, Versammlung, Beschluss, WEG-Plan, Versicherung, Benutzer …). entity = Typ aus list_entities, data = Felder. Relation-IDs (z. B. propertyId) müssen zum Mandanten gehören. Mietvertrag (lease): personId oder personIds (Array) für mehrere Mieter; weiteren Mieter später mit entity renter {leaseId, personId}, entfernen mit delete_record renter + Renter-ID aus list_leases.renters. Mietminderung (rent-reduction): {leaseId, from, to?, pct oder amount (je Monat), warm (Standard true = Bruttomiete, false = Kaltmiete), reason?}; schon erzeugte Sollstellungen werden nachgezogen. Kostenposition (cost) mit method CUSTOM: unitShares [{unitId, value}] (Festanteil bzw. Direktbetrag je Einheit des Objekts). Untergemeinschaft (subcommunity): {propertyId, name} an einem WEG-Objekt, Einheiten mit run_operation assign_subcommunity_units.",
    inputSchema: obj({ entity: entityEnum, data: rec }, ["entity", "data"]),
    run: (p, a) => apiCreate(p, String(a.entity), (a.data as Record<string, unknown>) ?? {}),
  },
  {
    name: "update_record",
    description: "Datensatz ändern. entity + id + data (nur zu ändernde Felder). Nur bei aktualisierbaren Entitäten (siehe list_entities.updatable). null oder \"\" leert ein optionales Feld. Mietvertrag (lease): endDate löscht offene Mietstufen nach dem Ende (Anzahl in droppedSteps); Überschneidung mit einem Vertrag derselben Einheit nur mit allowOverlap: true. Zahlung (payment): nur chargeId (null löst die Zuordnung), contractId (Vertrag, null löst), note, documentIds; aufteilen mit run_operation split_payment, als Kosten/Darlehen/Gesellschafter/Umbuchung buchen mit review_… Sollstellung (charge): period, dueDate, amount, description; zugeordnete Zahlungen bleiben. Mietminderung (rent-reduction): from, to, pct, amount, warm, reason; null leert to, pct, amount oder reason (Wechsel auf Betrag: pct null + amount). Kostenposition (cost): unitShares ersetzt die Festanteile; buildingId (Gebäude des Objekts) legt die Position nur auf dessen Einheiten um, null = ganzes Objekt; bei WEG-Objekten stattdessen subcommunityId. Gebäude (building): name sowie street, zip, city, buildYear, null = wie das Objekt. buildingId gibt es ebenso bei insurance, contract, maintenance, ticket, measure, document, appointment und note (null = ganzes Objekt, nicht zusammen mit unitId). Zähler (meter): serialNo, type, radioId (Funk-ID), marketLocationId (Marktlokations-ID, 11 Ziffern), installedAt, calibratedUntil (Eichfrist), buildingId (nur Zähler am Objekt, null = ganzes Objekt); Ablesung (reading): date, value, reason, note. Ticket: reporterMessage wird als Verlaufseintrag gespeichert (Melder wird benachrichtigt), visitAt null sagt den Termin ab. Dokumente (entity document): name, category, propertyId, unitId, personId sowie Vorgang leaseId, ticketId, maintenanceContractId, insuranceId, contractId, costEntryId, noteId; null oder \"\" löst eine Zuordnung.",
    inputSchema: obj({ entity: entityEnum, id: str, data: rec }, ["entity", "id", "data"]),
    run: (p, a) => apiUpdate(p, String(a.entity), String(a.id), (a.data as Record<string, unknown>) ?? {}),
  },
  {
    name: "delete_record",
    description: "Datensatz löschen. entity + id. Mandanten-gescopt. Bei entity document wird auch die Datei gelöscht (endgültig).",
    inputSchema: obj({ entity: entityEnum, id: str }, ["entity", "id"]),
    run: (p, a) => apiDelete(p, String(a.entity), String(a.id)),
  },
  {
    name: "list_operations",
    description:
      "Operationen (alles über Anlegen/Ändern/Löschen hinaus): Umsätze prüfen und buchen (review_…), Gesellschafter, Abrechnung festschreiben/versenden, Schlüssel, Ausgabenregeln, Mahnungen, Mieterhöhung, Mieterwechsel und Übergabe, Briefe, E-Mails, Posteingang, Fotos, WEG-Zahlungen, Bankabruf, Importe, Einstellungen, Auswertungen. Ohne Angaben Übersicht; q sucht (z. B. \"brief\"), name = eine Operation mit allen Parametern. Vor run_operation die Parameter mit name nachsehen.",
    inputSchema: obj({ name: str, q: str }),
    run: async (_p, a) => findOperations(a.name ? String(a.name) : undefined, a.q ? String(a.q) : undefined),
  },
  {
    name: "run_operation",
    description:
      "Operation ausführen. operation = Name aus list_operations, args = Parameter. Beispiele: run_charge_generation{month:'2026-02'}, run_dunning{}, apply_adjustment{id}, send_email{toAddress,subject,body} (draft:true = nur Entwurf, ändern mit update_email_draft{id,…}), import_camt{xml}.",
    inputSchema: obj({ operation: { type: "string", enum: OPERATION_NAMES }, args: rec }, ["operation"]),
    run: (p, a) => runOperation(p, String(a.operation), (a.args as Record<string, unknown>) ?? {}),
  },
  {
    name: "create_ticket",
    description: "Neues Ticket/Schadensmeldung anlegen. propertyId optional.",
    inputSchema: obj(
      { title: str, description: str, propertyId: str, priority: { type: "string", enum: ["NIEDRIG", "MITTEL", "HOCH"] } },
      ["title"],
    ),
    run: (p, a) =>
      data.createTicket(p.tenantId, {
        title: String(a.title),
        description: a.description ? String(a.description) : undefined,
        propertyId: a.propertyId ? String(a.propertyId) : undefined,
        priority: a.priority ? String(a.priority) : undefined,
      }),
  },
  {
    name: "create_person",
    description: "Neue Person/Kontakt anlegen (z. B. Interessent).",
    inputSchema: obj(
      { firstName: str, lastName: str, email: str, phone: str, type: str },
      ["lastName"],
    ),
    run: (p, a) =>
      data.createPerson(p.tenantId, {
        firstName: a.firstName ? String(a.firstName) : "",
        lastName: String(a.lastName),
        email: a.email ? String(a.email) : undefined,
        phone: a.phone ? String(a.phone) : undefined,
        type: a.type ? String(a.type) : undefined,
      }),
  },
];

const rpc = (id: unknown, result: unknown) => Response.json({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) =>
  Response.json({ jsonrpc: "2.0", id, error: { code, message } });

export async function POST(req: Request) {
  const principal = await authenticateBearer(req);
  if (!principal) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } },
      { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || body.jsonrpc !== "2.0") return rpcError(null, -32600, "Invalid Request");
  const { id, method, params } = body;

  // Notifications (keine Antwort erwartet)
  if (typeof method === "string" && method.startsWith("notifications/")) {
    return new Response(null, { status: 202 });
  }

  switch (method) {
    case "initialize":
      return rpc(id, {
        protocolVersion: params?.protocolVersion ?? PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "HaVeWa", version: "1.0.0" },
      });
    case "ping":
      return rpc(id, {});
    case "tools/list":
      return rpc(id, {
        tools: TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return rpcError(id, -32602, `Unbekanntes Tool: ${params?.name}`);
      try {
        const args = params?.arguments ?? {}, schema = tool.inputSchema as { properties: Record<string, object>; required: string[] };
        const extra = Object.keys(args).filter((k) => !Object.hasOwn(schema.properties, k));
        if (extra.length) throw new Error(`Unbekannte Parameter: ${extra.join(", ")}. Möglich: ${Object.keys(schema.properties).join(", ") || "keine"}`);
        const lacking = schema.required.filter((k) => args[k] == null || args[k] === "");
        if (lacking.length) throw new Error(`${lacking.join(", ")} erforderlich`);
        const result = await tool.run(principal, args);
        const page = result instanceof Page ? result : null;
        return rpc(id, { content: [{ type: "text", text: JSON.stringify(page ? page.rows : result) }, ...(page?.note ? [{ type: "text", text: page.note }] : [])] });
      } catch (e) {
        return rpc(id, {
          content: [{ type: "text", text: `Fehler: ${e instanceof Error ? e.message : "unbekannt"}` }],
          isError: true,
        });
      }
    }
    default:
      return rpcError(id, -32601, `Methode nicht unterstützt: ${method}`);
  }
}

// Manche Clients prüfen GET (SSE-Stream). Stateless → nicht unterstützt.
export function GET() {
  return new Response("MCP: bitte POST (JSON-RPC) verwenden.", { status: 405 });
}
