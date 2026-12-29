import { authenticateBearer, type ApiPrincipal } from "@/lib/api-auth";
import * as data from "@/lib/api-data";
import { apiCreate, apiUpdate, apiDelete, listEntities, ENTITIES } from "@/lib/api-write";
import { runOperation, listOperations, OPERATION_NAMES } from "@/lib/api-ops";
import { computeStatement } from "@/server/statements";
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

const TOOLS: Tool[] = [
  {
    name: "portfolio_summary",
    description: "Kennzahlen-Überblick: Objekte, Einheiten, Vermietung, Sollmiete/Monat, offene Posten, offene Tickets.",
    inputSchema: obj({}),
    run: (p) => data.portfolioSummary(p.tenantId),
  },
  {
    name: "list_properties",
    description: "Alle Objekte (Liegenschaften) mit Adresse, Verwaltungsart und Einheitenzahl.",
    inputSchema: obj({}),
    run: (p) => data.listProperties(p.tenantId),
  },
  {
    name: "get_property",
    description: "Ein Objekt mit Gebäuden, Einheiten (inkl. subcommunityId) und Untergemeinschaften (subcommunities: id, name, unitIds).",
    inputSchema: obj({ id: str }, ["id"]),
    run: (p, a) => data.getProperty(p.tenantId, String(a.id)),
  },
  {
    name: "list_units",
    description: "Alle Einheiten (Wohnungen/Gewerbe/Stellplätze) mit Objekt, Fläche und Zimmern.",
    inputSchema: obj({}),
    run: (p) => data.listUnits(p.tenantId),
  },
  {
    name: "list_persons",
    description:
      "Alle Personen/Kontakte (Mieter, Eigentümer, Interessenten, Handwerker …). Optional filtern: phone (Schreibweise egal, \"+49 151 2345678\" findet \"0151 2345678\") und/oder email (ohne Groß-/Kleinschreibung).",
    inputSchema: obj({ phone: str, email: str }),
    run: (p, a) => data.listPersons(p.tenantId, { phone: a.phone ? String(a.phone) : undefined, email: a.email ? String(a.email) : undefined }),
  },
  {
    name: "list_leases",
    description: "Alle Mietverträge mit Objekt, Einheit, Mieter (personIds, tenants, renters mit Renter-ID zum Entfernen), Kaltmiete, Mietminderungen (reductions, ändern über entity rent-reduction) und Laufzeit.",
    inputSchema: obj({}),
    run: (p) => data.listLeases(p.tenantId),
  },
  {
    name: "list_tickets",
    description:
      "Alle Instandhaltungs-/Schadens-Tickets mit Beschreibung, Status, Priorität, Objekt/Einheit (IDs + Bezeichnung), Zuständigkeit, Erstelldatum und Verlauf (updates: Datum, Autor, Status, Termin, Kommentar). Kommentar schreiben: run_operation add_ticket_update.",
    inputSchema: obj({}),
    run: (p) => data.listTickets(p.tenantId),
  },
  {
    name: "list_open_items",
    description: "Offene Posten (unbezahlte Sollstellungen) mit Betrag, Fälligkeit und Überfälligkeit.",
    inputSchema: obj({}),
    run: (p) => data.listOpenItems(p.tenantId),
  },
  {
    name: "list_owners",
    description: "Alle Eigentümer-Zuordnungen (Person je Einheit mit Anteil in Tausendstel) inkl. personId, unitId und propertyId.",
    inputSchema: obj({}),
    run: (p) => data.listOwners(p.tenantId),
  },
  {
    name: "list_meters",
    description:
      "Zähler (Strom/Wasser/Wärme …) mit unitId/propertyId (Haupt-/Allgemeinzähler: unitId null, nur propertyId), Einbauort (location), Schlagworten (tags), Funk-ID (radioId), Eichfrist (calibratedUntil), letztem Stand und Ablesehistorie (readings mit reason/note, neueste zuerst). Zählerwechsel: active, installedAt, removedAt, replacesId/replacedById verknüpfen alten und neuen Zähler. Optional: meterId, since/until (YYYY-MM-DD), limit je Zähler. Wechsel erfassen: run_operation exchange_meter; Stände per Zählernummer/Funk-ID: run_operation record_readings.",
    inputSchema: obj({ meterId: str, since: str, until: str, limit: int }),
    run: (p, a) =>
      data.listMeters(p.tenantId, {
        meterId: a.meterId ? String(a.meterId) : undefined, since: a.since ? String(a.since) : undefined,
        until: a.until ? String(a.until) : undefined, limit: Number(a.limit) || undefined,
      }),
  },
  {
    name: "list_costs",
    description:
      "Kostenpositionen (Betriebskosten, Grundlage von Abrechnung und Anlage V) mit Konto aus dem Kontenplan (accountId, account), Betrag, abziehbarem Anteil für die Anlage V (taxDeductible, null = voller Betrag), Schlüssel, Umlagefähigkeit, Untergemeinschaft, Einheitstypen, Verbrauchsanteil, CO2, externer Abrechnung, Notiz und Festanteilen (unitShares bei CUSTOM). Optional propertyId und year. Vor dem Anlegen prüfen, um Dubletten zu vermeiden.",
    inputSchema: obj({ propertyId: str, year: int }),
    run: (p, a) => data.listCosts(p.tenantId, { propertyId: a.propertyId ? String(a.propertyId) : undefined, year: Number(a.year) || undefined }),
  },
  {
    name: "get_statement",
    description:
      "Betriebskostenabrechnung eines Objekts und Abrechnungsjahres berechnen (nur lesen, nichts wird gebucht oder versendet). year = Jahr, in dem der Abrechnungszeitraum beginnt (Objekt-Feld billingStartMonth, z. B. 5 → year 2025 = 01.05.2025–30.04.2026); Ergebnis enthält period (Label, Zeitraum). Je Einheit/Mietverhältnis umgelegte Kosten, Vorauszahlung und Saldo (>0 Guthaben, <0 Nachzahlung), dazu Summe der umlagefähigen Kosten. Zum Prüfen vor dem Versand.",
    inputSchema: obj({ propertyId: str, year: int }, ["propertyId", "year"]),
    run: async (p, a) => {
      const st = await computeStatement(p.tenantId, String(a.propertyId), Number(a.year));
      if (!st.property) throw new Error("Objekt nicht gefunden");
      return {
        property: { id: st.property.id, name: st.property.name },
        year: Number(a.year),
        period: { label: st.period.label, text: st.period.text, startMonth: st.period.startMonth },
        totalUmlage: st.totalUmlage,
        costs: st.costs.map((c) => ({ id: c.id, type: c.type, amount: c.amount, method: c.method, umlagefaehig: c.umlagefaehig })),
        units: st.units.map((u) => ({
          unitId: u.id, unit: u.label, leaseId: u.leaseId, renters: u.renterNames, timeShare: u.timeShare, flatRate: u.flatRate,
          allocated: u.allocated, prepayment: u.prepayment, balance: u.balance,
        })),
      };
    },
  },
  {
    name: "list_cost_bookings",
    description:
      "Einzelbuchungen einer Kostenposition (#204) mit Datum, Betrag, Text, verknüpfter Zahlung (paymentId) und externalId. Hat eine Position Buchungen, ist ihr Betrag deren Summe. Anlegen/Ändern/Löschen über create_record/update_record/delete_record mit entity cost-booking (Felder costEntryId, date, amount, text, paymentId, externalId; gleiche externalId legt nichts doppelt an).",
    inputSchema: obj({ costId: str }, ["costId"]),
    run: (p, a) => data.listCostBookings(p.tenantId, String(a.costId)),
  },
  {
    name: "list_cost_accounts",
    description:
      "Eigener Kontenplan (#202): Konten mit Nummer, Bezeichnung, Kostenart (costType), aktiv und Anzahl zugeordneter Kostenpositionen. Kostenpositionen ohne accountId laufen auf dem Standardkonto ihrer Kostenart. Anlegen/Ändern über create_record/update_record mit entity cost-account; Kostenposition zuordnen über update_record entity cost mit accountId (die Kostenart folgt dem Konto, null löst die Zuordnung).",
    inputSchema: obj({}),
    run: (p) => data.listCostAccounts(p.tenantId),
  },
  {
    name: "list_accounts",
    description: "Alle Konten (Bank/Kaution/Rücklage) mit Saldo.",
    inputSchema: obj({}),
    run: (p) => data.listAccounts(p.tenantId),
  },
  {
    name: "list_charges",
    description: "Alle Sollstellungen (Forderungen) mit Betrag, Fälligkeit und bereits gezahltem Betrag.",
    inputSchema: obj({}),
    run: (p) => data.listCharges(p.tenantId),
  },
  {
    name: "list_payments",
    description: "Alle Zahlungen (Ein-/Ausgänge) mit Betrag, Datum, Konto und Verwendungszweck.",
    inputSchema: obj({}),
    run: (p) => data.listPayments(p.tenantId),
  },
  {
    name: "list_documents",
    description: "Alle Dokumente (Verträge, Rechnungen, Protokolle, Abrechnungen, Teilungserklärung …) mit Kategorie, propertyId/unitId und E-Rechnungs-Daten. Optional q: Volltextsuche in Name und Textinhalt (auch nach Texterkennung), Treffer mit snippet.",
    inputSchema: obj({ q: str }),
    run: (p, a) => data.listDocuments(p.tenantId, { q: typeof a.q === "string" ? a.q : undefined }),
  },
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
  {
    name: "list_meetings",
    description: "Alle Eigentümerversammlungen mit Datum, Status, Ort, Anzahl TOPs und Beschlüsse.",
    inputSchema: obj({}),
    run: (p) => data.listMeetings(p.tenantId),
  },
  {
    name: "list_resolutions",
    description: "Beschlusssammlung (§24 WEG): alle Beschlüsse je Objekt mit Nummer, Text, Ergebnis und Abstimmung.",
    inputSchema: obj({}),
    run: (p) => data.listResolutions(p.tenantId),
  },
  {
    name: "list_economic_plans",
    description: "WEG-Wirtschaftspläne (§28) je Objekt/Jahr mit Gesamtbetrag und monatlichem Hausgeld.",
    inputSchema: obj({}),
    run: (p) => data.listEconomicPlans(p.tenantId),
  },
  {
    name: "list_reserves",
    description: "Erhaltungsrücklagen je Objekt mit aktuellem Saldo.",
    inputSchema: obj({}),
    run: (p) => data.listReserves(p.tenantId),
  },
  {
    name: "list_appointments",
    description: "Alle Termine (Besichtigung/Versammlung/Wartung/Frist) mit Start, Ende und Ort.",
    inputSchema: obj({}),
    run: (p) => data.listAppointments(p.tenantId),
  },
  {
    name: "list_tasks",
    description: "Alle Aufgaben/Wiedervorlagen mit Fälligkeit und Status.",
    inputSchema: obj({}),
    run: (p) => data.listTasks(p.tenantId),
  },
  {
    name: "list_contractors",
    description: "Alle Handwerker/Dienstleister mit Gewerk und Kontakt.",
    inputSchema: obj({}),
    run: (p) => data.listContractors(p.tenantId),
  },
  {
    name: "list_maintenance_contracts",
    description: "Alle Wartungsverträge mit Intervall, nächster Fälligkeit und Dienstleister.",
    inputSchema: obj({}),
    run: (p) => data.listMaintenanceContracts(p.tenantId),
  },
  {
    name: "list_insurances",
    description: "Alle Versicherungen je Objekt mit Typ, Versicherer, Police und Jahresprämie; buildingId/building = nur dieses Gebäudes, null = ganzes Objekt.",
    inputSchema: obj({}),
    run: (p) => data.listInsurances(p.tenantId),
  },
  {
    name: "list_property_taxes",
    description: "Grundsteuer je Objekt (Aktenzeichen, Messbetrag, Hebesatz, berechneter Jahresbetrag).",
    inputSchema: obj({}),
    run: (p) => data.listPropertyTaxes(p.tenantId),
  },
  {
    name: "create_task",
    description: "Neue Aufgabe/Wiedervorlage anlegen. dueDate optional als YYYY-MM-DD.",
    inputSchema: obj({ title: str, dueDate: str }, ["title"]),
    run: (p, a) => data.createTask(p.tenantId, { title: String(a.title), dueDate: a.dueDate ? String(a.dueDate) : undefined }),
  },
  {
    name: "list_entities",
    description:
      "Schema-Discovery: alle Entitäten mit Feldern und Relationen; creatable = create_record möglich, updatable = update_record möglich. IMMER zuerst aufrufen, bevor create_record/update_record genutzt wird, um die korrekten Feldnamen zu kennen.",
    inputSchema: obj({}),
    run: async () => listEntities(),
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
    description: "Datensatz ändern. entity + id + data (nur zu ändernde Felder). Nur bei aktualisierbaren Entitäten (siehe list_entities.updatable). Zahlung (payment): nur chargeId (null löst die Zuordnung), note, documentIds; aufteilen mit run_operation split_payment. Sollstellung (charge): period, dueDate, amount, description; zugeordnete Zahlungen bleiben. Mietminderung (rent-reduction): from, to, pct, amount, warm, reason; null leert to, pct, amount oder reason (Wechsel auf Betrag: pct null + amount). Kostenposition (cost): unitShares ersetzt die Festanteile; buildingId (Gebäude des Objekts) legt die Position nur auf dessen Einheiten um, null = ganzes Objekt; bei WEG-Objekten stattdessen subcommunityId. Zähler (meter): serialNo, type, radioId (Funk-ID), installedAt, calibratedUntil (Eichfrist), buildingId (nur Zähler am Objekt, null = ganzes Objekt); Versicherung (insurance): buildingId (Gebäude des Objekts, null = ganzes Objekt, nicht bei WEG); Gebäude (building): street, zip, city, buildYear (eigene Anschrift bzw. Baujahr des Hauses, leer = die des Objekts); buildingId (nur dieses Hauses, null = ganzes Objekt) auch bei maintenance, appointment sowie ohne Wohnung bei ticket, note und document; Ablesung (reading): date, value, reason, note. Ticket: reporterMessage wird als Verlaufseintrag gespeichert (Melder wird benachrichtigt), visitAt null sagt den Termin ab. Dokumente (entity document): name, category, propertyId, buildingId, unitId, personId sowie Vorgang leaseId, ticketId, maintenanceContractId, insuranceId, costEntryId, noteId; null oder \"\" löst eine Zuordnung.",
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
      "Verfügbare Operationen (kein reines CRUD): Sollstellungslauf, Mahnlauf, Mietanpassung anwenden, Wartung fortschreiben, Zeiterfassung, Ticket-Kommentar, Bank-Import, Zahlung aufteilen, Untergemeinschaft zuordnen, Zählerwechsel, Zählerstände per Zählernummer/Funk-ID, E-Mail senden, Dokument-Upload (auch per URL), Texterkennung, Konfiguration. Zuerst aufrufen, um Namen + Parameter zu kennen.",
    inputSchema: obj({}),
    run: async () => listOperations(),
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
        const result = await tool.run(principal, params?.arguments ?? {});
        return rpc(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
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
