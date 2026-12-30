// OpenAPI 3.1 Beschreibung der HaVeWa REST-API. Öffentlich (keine Geheimnisse),
// dient Scalar/Swagger als Referenz.

const query = (name: string, description?: string, type = "string") => ({ name, in: "query", required: false, schema: { type }, ...(description ? { description } : {}) });
const inPath = (name: string) => ({ name, in: "path", required: true, schema: { type: "string" } });

/** Filter und Seiten, die alle Listen gemeinsam haben. */
const LIST_QUERY = [
  query("filter", 'JSON {Feld: Wert | Liste | null | {"from","to"} | {"contains"} | {"not"}}, auch über Beziehungen, z. B. {"lease.unit.label":"EG"}'),
  query("q", "Suchtext"), query("fields", "nur diese Felder, kommagetrennt"), query("sort", "Feld, absteigend mit -, mehrere kommagetrennt"),
  query("limit", undefined, "integer"), query("offset", undefined, "integer"), query("from", "ab JJJJ-MM-TT"), query("to", "bis einschließlich JJJJ-MM-TT"),
  ...["propertyId", "unitId", "leaseId", "personId", "accountId", "contractId", "status"].map((k) => query(k)),
];

const getOp = (tag: string, summary: string, description?: string, parameters: object[] = []) => ({
  tags: [tag],
  summary,
  ...(description ? { description } : {}),
  security: [{ bearerAuth: [] }],
  parameters,
  responses: { "200": { description: "OK" }, "400": { description: "Bad request" }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } },
});
const listOp = (tag: string, summary: string) => ({
  tags: [tag],
  summary,
  security: [{ bearerAuth: [] }],
  parameters: LIST_QUERY as object[],
  responses: { "200": { description: "Array; X-Total-Count = Treffer insgesamt" }, "400": { description: "Unbekannter Filter" }, "401": { description: "Unauthorized" } },
});

const spec = {
  openapi: "3.1.0",
  info: {
    title: "HaVeWa API",
    version: "1.0.0",
    description:
      "REST-API der Hausverwaltungssoftware HaVeWa. Authentifizierung per Bearer-Token " +
      "(persönlicher Zugangstoken aus den Einstellungen). Alle Daten sind auf den Mandanten des Tokens beschränkt.",
  },
  servers: [{ url: "/" }],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", description: "Persönlicher API-Token (Einstellungen → API- & MCP-Zugänge)" },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/api/v1/me": {
      get: { tags: ["Allgemein"], summary: "Eigene Info + Portfolio-Kennzahlen", security: [{ bearerAuth: [] }], responses: { "200": { description: "OK" }, "401": { description: "Unauthorized" } } },
    },
    "/api/v1/properties": { get: listOp("Objekte", "Objekte auflisten") },
    "/api/v1/properties/{id}": {
      get: {
        tags: ["Objekte"],
        summary: "Objekt mit Gebäuden & Einheiten",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "OK" }, "404": { description: "Not found" } },
      },
    },
    "/api/v1/units": { get: listOp("Einheiten", "Einheiten auflisten") },
    "/api/v1/meters": {
      get: {
        ...listOp("Einheiten", "Zähler mit Ablesehistorie und Zählerwechsel"),
        description:
          "Je Zähler unitId, propertyId (Haupt-/Allgemeinzähler am Objekt: unitId null), location, tags, createdAt, lastReading und readings [{id, date, value}] (neueste zuerst). Zählerwechsel: active, installedAt, removedAt, " +
          "replacesId/replacedById. Wechsel erfassen: POST /api/v1/operations/exchange_meter {meterId, date, finalValue, serialNo, initialValue}.",
        parameters: [
          ...LIST_QUERY.filter((x) => x.name !== "limit"),
          query("pageSize", "Zähler je Seite (limit zählt Ablesungen je Zähler)", "integer"),
          { name: "meterId", in: "query", required: false, schema: { type: "string" } },
          { name: "since", in: "query", required: false, schema: { type: "string", format: "date" } },
          { name: "until", in: "query", required: false, schema: { type: "string", format: "date" } },
          { name: "limit", in: "query", required: false, schema: { type: "integer" }, description: "höchstens so viele Ablesungen je Zähler" },
        ],
      },
    },
    "/api/v1/costs": {
      get: {
        ...listOp("Finanzen", "Kostenpositionen auflisten"),
        description: "Betrag, Schlüssel, Umlagefähigkeit, Untergemeinschaft, Einheitstypen, Verbrauchsanteil, CO2, externe Abrechnung, Notiz, unitShares [{unitId, unit, value}] bei CUSTOM, documentCount.",
        parameters: [
          ...LIST_QUERY,
          { name: "year", in: "query", required: false, schema: { type: "integer" } },
        ],
      },
    },
    "/api/v1/owners": { get: listOp("Einheiten", "Eigentümer-Zuordnungen auflisten (mit personId, unitId, propertyId)") },
    "/api/v1/leases": {
      get: {
        ...listOp("Verträge", "Mietverträge auflisten"),
        description: "Je Vertrag personIds, tenants (Namen) und renters [{id, personId, name}]; die Renter-ID dient zum Entfernen eines Mieters (DELETE /api/v1/records/renter/{id}). Mietminderungen: reductions [{id, from, to, pct, amount, warm, reason}], ändern über /api/v1/records/rent-reduction.",
      },
    },
    "/api/v1/cost-bookings": { get: { ...listOp("Finanzen", "Einzelbuchungen der Kostenpositionen auflisten"), parameters: [...LIST_QUERY, query("costId", "nur diese Kostenposition")] } },
    "/api/v1/cost-accounts": { get: listOp("Finanzen", "Kontenplan auflisten") },
    "/api/v1/measures": { get: listOp("Instandhaltung", "Maßnahmen der Haus- und Wohnungsakte auflisten") },
    "/api/v1/portfolio-summary": { get: getOp("Allgemein", "Kennzahlen des Bestands") },
    "/api/v1/statement": {
      get: getOp("Finanzen", "Betriebskostenabrechnung lesen", "Festgeschriebener Stand (run gesetzt, lineId je Zeile), sonst live berechnet (run null).", [
        { ...query("propertyId"), required: true }, { ...query("year", "Beginn des Abrechnungszeitraums", "integer"), required: true }, query("items", "true = Rechenweg je Kostenposition", "boolean"),
      ]),
    },
    "/api/v1/documents/{id}/text": { get: getOp("Dokumente", "Text eines Dokuments", "Seiten aus Textlayer bzw. Texterkennung.", [inPath("id"), query("maxChars", undefined, "integer")]) },
    "/api/v1/files": { get: getOp("Dateien", "Verfügbare PDFs, Exporte und Vorlagen", "Je Datei Name, Parameter und Pflichtangaben.") },
    "/api/v1/files/{name}": {
      get: getOp("Dateien", "Datei erzeugen und laden", "Z. B. statement?propertyId=&year=, dunning?chargeId=, anlage-v?propertyId=&year=, datev, sepa. Parameter laut GET /api/v1/files.", [inPath("name")]),
      post: { ...getOp("Dateien", "Datei mit Parametern als JSON erzeugen", "Für lange Angaben, z. B. letter-preview.", [inPath("name")]), requestBody: { content: { "application/json": { schema: { type: "object", additionalProperties: true } } } } },
    },
    "/api/v1/open-items": { get: listOp("Finanzen", "Offene Posten auflisten") },
    "/api/v1/accounts": { get: listOp("Finanzen", "Konten + Saldo auflisten") },
    "/api/v1/charges": { get: listOp("Finanzen", "Sollstellungen auflisten") },
    "/api/v1/payments": {
      get: {
        ...listOp("Finanzen", "Zahlungen auflisten"),
        description:
          "Mit chargeId, note und splitFromId (Teilbetrag einer aufgeteilten Zahlung). Zuordnen/lösen: PATCH /api/v1/records/payment/{id} {chargeId | null, note, documentIds}; " +
          "aufteilen: POST /api/v1/operations/split_payment {id, amount, chargeId}.",
      },
    },
    "/api/v1/documents": {
      get: {
        ...listOp("Dokumente", "Dokumente auflisten"),
        description: "Optional q: Suche in Dateiname und Textinhalt (PDF-Textlayer, auch nach Texterkennung), Treffer mit snippet.",
      },
    },
    "/api/v1/documents/{id}/content": {
      get: {
        tags: ["Dokumente"],
        summary: "Datei eines Dokuments laden",
        description: "Liefert die gespeicherte Datei mit MIME-Typ und Dateinamen (Content-Disposition).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "Datei" }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } },
      },
      put: {
        tags: ["Dokumente"],
        summary: "Datei eines Dokuments ersetzen",
        description:
          "Z. B. durch eine OCR-Fassung einer gescannten PDF. id, Kategorie und Verknüpfungen bleiben. multipart/form-data mit Feld file (optional name) " +
          "oder der Inhalt direkt als Body (Content-Type = MIME-Typ, Dateiname per ?name=).",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          { name: "name", in: "query", required: false, schema: { type: "string" } },
        ],
        requestBody: {
          content: {
            "multipart/form-data": { schema: { type: "object", properties: { file: { type: "string", format: "binary" }, name: { type: "string" } }, required: ["file"] } },
            "application/octet-stream": { schema: { type: "string", format: "binary" } },
          },
        },
        responses: { "200": { description: "{id, name, mime, size}" }, "400": { description: "Leer oder zu groß" }, "401": { description: "Unauthorized" }, "404": { description: "Not found" } },
      },
    },
    "/api/v1/meetings": { get: listOp("Versammlung", "Eigentümerversammlungen auflisten") },
    "/api/v1/resolutions": { get: listOp("Versammlung", "Beschlusssammlung auflisten") },
    "/api/v1/economic-plans": { get: listOp("WEG", "Wirtschaftspläne auflisten") },
    "/api/v1/reserves": { get: listOp("WEG", "Erhaltungsrücklagen + Saldo auflisten") },
    "/api/v1/appointments": { get: listOp("Kalender", "Termine auflisten") },
    "/api/v1/contractors": { get: listOp("Instandhaltung", "Handwerker/Dienstleister auflisten") },
    "/api/v1/maintenance-contracts": { get: listOp("Instandhaltung", "Wartungsverträge auflisten") },
    "/api/v1/contracts": { get: listOp("Instandhaltung", "Verträge mit Versorgern und Dienstleistern auflisten") },
    "/api/v1/insurances": { get: listOp("Weitere", "Versicherungen auflisten") },
    "/api/v1/property-taxes": { get: listOp("Weitere", "Grundsteuer auflisten") },
    "/api/v1/operations": {
      get: {
        tags: ["Operationen"],
        summary: "Verfügbare Operationen (kein reines CRUD)",
        description:
          "Alles über Anlegen/Ändern/Löschen hinaus, je mit Parametern, Pflichtangaben, adminOnly und readOnly: Sollstellungs- und Mahnlauf, Umsätze prüfen und buchen (review_…), Gesellschafter, " +
          "Abrechnung festschreiben und versenden, Schlüssel, Ausgabenregeln, Mieterhöhung, Mieterwechsel und Übergabe, Briefe, E-Mails, Posteingang, Fotos, WEG-Zahlungen, Bankabruf, Importe, Einstellungen, Auswertungen. " +
          "Ausführen: POST /api/v1/operations/{name} mit den Parametern im Body.",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "OK" }, "401": { description: "Unauthorized" } },
      },
    },
    "/api/v1/operations/{name}": {
      post: {
        tags: ["Operationen"],
        summary: "Operation ausführen",
        description:
          "Unbekannte Parameter werden abgelehnt (400), passt der Zustand nicht, kommt 409. name z. B. run_charge_generation, run_dunning, apply_adjustment, send_email, import_camt, upload_document … " +
          "add_ticket_update {ticketId, message, status?, visitAt?, notifyReporter?}: Kommentar in den Ticket-Verlauf (Autor = API-Benutzer), " +
          "optional Status/Handwerkertermin ändern; ein Melder wird wie in der Oberfläche benachrichtigt (notifyReporter false unterdrückt das). " +
          "record_readings {readings: [{meter, date, value, reason?, note?}], propertyId?}: Zählerstände per Zählernummer oder Funk-ID, z. B. von einem Gateway; " +
          "gleicher Zähler, Tag und Stand wird nicht doppelt angelegt. ocr_document {id}: Texterkennung einer gescannten PDF. " +
          "upload_document {url} lädt die Datei von einer http(s)-URL (interne Adressen gesperrt). " +
          "send_email {toAddress, subject, body, draft: true} legt nur einen Entwurf an, update_email_draft {id, …} ändert ihn (409, wenn geplant oder gesendet).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "name", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        responses: { "200": { description: "OK" }, "400": { description: "Bad request" }, "403": { description: "Forbidden" }, "404": { description: "Not found" }, "409": { description: "Zustand passt nicht oder Bestätigung nötig" } },
      },
    },
    "/api/v1/records": {
      get: {
        tags: ["Schreiben"],
        summary: "Schema-Discovery: Entitäten + Felder (creatable, updatable)",
        description:
          "Alle Entitäten mit Feldnamen und Relationen; mit ?entity= auch Typen, erlaubte Werte, Pflichtfelder, leerbare Felder, Beziehungen und Kurzfilter. " +
          "Lesen: GET /api/v1/records/{entity} bzw. …/{id}. Anlegen: POST /api/v1/records/{entity}. Ändern: PATCH /api/v1/records/{entity}/{id}. Löschen: DELETE …",
        security: [{ bearerAuth: [] }],
        parameters: [query("entity", "nur diese Entität, ausführlich")],
        responses: { "200": { description: "OK" }, "401": { description: "Unauthorized" } },
      },
    },
    "/api/v1/records/{entity}": {
      get: getOp("Lesen", "Beliebige Tabelle auflisten", "Ergebnis {entity, total, offset, limit, rows}, Standard 100 Zeilen, höchstens 1000. include = Beziehungen mitlesen, kommagetrennt.", [inPath("entity"), ...LIST_QUERY, query("include")]),
      post: {
        tags: ["Schreiben"],
        summary: "Datensatz anlegen (generisch)",
        description:
          "entity z. B. property, unit, person, lease, charge, payment, meeting, resolution, insurance, user … Mietvertrag (lease): personId oder personIds (Array, mehrere Mieter), optional paymentReference (Zahlungskennung/VS für die Bankzuordnung). " +
          "Mitmieter (renter): {leaseId, personId} fügt einem bestehenden Vertrag eine weitere Person hinzu; ist sie schon Mieter, kommt die vorhandene ID mit existing: true zurück. " +
          "Mietminderung (rent-reduction): {leaseId, from, to?, pct oder amount (je Monat), warm (Standard true = Bruttomiete, false = Kaltmiete), reason?}; schon erzeugte Sollstellungen werden nachgezogen. " +
          "Kostenposition (cost) mit method CUSTOM: unitShares [{unitId, value}] für Einheiten des Objekts. Untergemeinschaft (subcommunity): {propertyId, name} an einem WEG-Objekt.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "entity", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        responses: { "201": { description: "Created" }, "400": { description: "Bad request" }, "403": { description: "Forbidden" } },
      },
    },
    "/api/v1/records/{entity}/{id}": {
      get: getOp("Lesen", "Datensatz mit allen Feldern", "Einstellungen: /api/v1/records/settings/current (Geheimes nur als gesetzt ja/nein).", [inPath("entity"), inPath("id"), query("include")]),
      patch: {
        tags: ["Schreiben"],
        summary: "Datensatz ändern (generisch)",
        description:
          "Nur gesendete Felder ändern sich. Zahlung (payment): nur chargeId (null löst), note, documentIds. Sollstellung (charge): period, dueDate, amount, description; Zahlungen bleiben zugeordnet. " +
          "Mietminderung (rent-reduction): from, to, pct, amount, warm, reason; null leert to, pct, amount oder reason (Wechsel auf Betrag: pct null + amount). " +
          "Kostenposition (cost): unitShares ersetzt die Festanteile. Zähler (meter): serialNo, type, radioId, installedAt, calibratedUntil. Ablesung (reading): date, value, reason, note. Untergemeinschaft: name. Ticket: reporterMessage wird als Verlaufseintrag gespeichert (Melder wird benachrichtigt), visitAt null sagt den Handwerkertermin ab. Dokumente (entity document): name, category, propertyId, unitId, personId sowie Vorgang leaseId, ticketId, maintenanceContractId, insuranceId, costEntryId, noteId; null oder \"\" löst eine Zuordnung. Dokumente werden über die Operation upload_document angelegt (contentBase64 oder url).",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "entity", in: "path", required: true, schema: { type: "string" } },
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: true } } } },
        responses: { "200": { description: "OK" }, "404": { description: "Not found" }, "405": { description: "Nicht aktualisierbar" } },
      },
      delete: {
        tags: ["Schreiben"],
        summary: "Datensatz löschen (generisch)",
        description: "Bei entity document werden Datensatz und Datei endgültig gelöscht. entity renter + Renter-ID entfernt einen Mieter vom Vertrag.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "entity", in: "path", required: true, schema: { type: "string" } },
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "OK" }, "404": { description: "Not found" } },
      },
    },
    "/api/v1/tasks": {
      get: listOp("Aufgaben", "Aufgaben auflisten"),
      post: {
        tags: ["Aufgaben"],
        summary: "Aufgabe anlegen",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title"],
                properties: { title: { type: "string" }, dueDate: { type: "string", format: "date" } },
              },
            },
          },
        },
        responses: { "201": { description: "Created" }, "400": { description: "Bad request" } },
      },
    },
    "/api/v1/persons": {
      get: {
        ...listOp("Personen", "Personen auflisten"),
        parameters: [
          ...LIST_QUERY,
          { name: "phone", in: "query", required: false, schema: { type: "string" }, description: "Telefonnummer, Schreibweise egal (+49 151 2345678 findet 0151 2345678)" },
          { name: "email", in: "query", required: false, schema: { type: "string" }, description: "E-Mail, ohne Groß-/Kleinschreibung" },
        ],
      },
      post: {
        tags: ["Personen"],
        summary: "Person anlegen",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["lastName"],
                properties: {
                  firstName: { type: "string" },
                  lastName: { type: "string" },
                  email: { type: "string" },
                  phone: { type: "string" },
                  type: { type: "string", enum: ["MIETER", "EIGENTUEMER", "INTERESSENT", "HANDWERKER", "MAKLER", "BANK", "SONSTIGE"] },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Created" }, "400": { description: "Bad request" } },
      },
    },
    "/api/v1/tickets": {
      get: {
        ...listOp("Instandhaltung", "Tickets auflisten"),
        description:
          "Mit description, propertyId/property, unitId/unit, visitAt, createdAt und Verlauf updates [{createdAt, author, status, visitAt, message}]. " +
          "Kommentar schreiben: POST /api/v1/operations/add_ticket_update.",
      },
      post: {
        tags: ["Instandhaltung"],
        summary: "Ticket anlegen",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["title"],
                properties: {
                  title: { type: "string" },
                  description: { type: "string" },
                  propertyId: { type: "string" },
                  priority: { type: "string", enum: ["NIEDRIG", "MITTEL", "HOCH"] },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Created" }, "400": { description: "Bad request" } },
      },
    },
  },
};

export function GET() {
  return Response.json(spec);
}
