// Spaltenzuordnung für CSV-Importe. Header werden case-insensitiv und mit
// deutschen wie englischen Aliassen erkannt (#33), damit ein CSV mit den in der
// UI sichtbaren deutschen Spaltennamen ebenso funktioniert wie eines mit den
// englischen Feldnamen.

export type ColSpec = Record<string, string[]>; // Feld -> erlaubte Alias-Header

/** Liefert je Feld den Spaltenindex im Header (-1 wenn nicht gefunden). */
export function mapColumns(header: string[], spec: ColSpec): Record<string, number> {
  const h = header.map((x) => x.trim().toLowerCase());
  const out: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(spec)) {
    out[field] = h.findIndex((x) => aliases.includes(x));
  }
  return out;
}

export const PERSON_COLS: ColSpec = {
  firstName: ["firstname", "vorname"],
  lastName: ["lastname", "nachname", "name"],
  salutation: ["salutation", "anrede", "title"],
  email: ["email", "e-mail", "mail"],
  phone: ["phone", "telefon", "tel", "telefonnummer"],
  type: ["type", "typ", "art", "rolle"],
  note: ["note", "notiz", "bemerkung", "anmerkung"],
};

export const PROPERTY_COLS: ColSpec = {
  name: ["name", "objekt", "bezeichnung"],
  street: ["street", "straße", "strasse", "str"],
  zip: ["zip", "plz", "postleitzahl"],
  city: ["city", "ort", "stadt"],
  type: ["type", "typ", "art"],
  management: ["management", "verwaltung", "verwaltungsart"],
};

export const UNIT_COLS: ColSpec = {
  property: ["property", "objekt", "immobilie"],
  building: ["building", "gebäude", "gebaeude", "haus"],
  label: ["label", "bezeichnung", "name", "nummer", "nr", "wohnung"],
  type: ["type", "typ", "art"],
  area: ["area", "fläche", "flaeche", "größe", "groesse", "m2", "qm", "wohnfläche", "wohnflaeche"],
  rooms: ["rooms", "zimmer", "räume", "raeume", "zimmeranzahl"],
  mea: ["mea", "miteigentumsanteil", "miteigentumsanteile", "anteil"],
};

// Zählerstände (#146): Zuordnung über Zählernummer oder Funk-ID
export const READING_COLS: ColSpec = {
  meter: ["meter", "zähler", "zaehler", "zählernummer", "zaehlernummer", "serialno", "seriennummer", "funk-id", "funkid", "radioid", "gerätenummer", "geraetenummer"],
  date: ["date", "datum", "ablesedatum", "stichtag"],
  value: ["value", "stand", "zählerstand", "zaehlerstand", "wert", "reading"],
  reason: ["reason", "grund", "ablesegrund"],
  note: ["note", "notiz", "bemerkung"],
};

// Wert-Aliasse für Enum-Spalten (deutsche Eingaben auf die internen Codes).
export function normalizeEnum(value: string | undefined, map: Record<string, string>, fallback: string): string {
  if (!value) return fallback;
  const v = value.trim().toLowerCase();
  return map[v] ?? fallback;
}

export const PROPERTY_TYPE_MAP: Record<string, string> = {
  wohnen: "WOHNEN", wohnung: "WOHNEN", residential: "WOHNEN",
  gewerbe: "GEWERBE", commercial: "GEWERBE",
  gemischt: "GEMISCHT", mixed: "GEMISCHT",
};
export const MANAGEMENT_MAP: Record<string, string> = {
  miet: "MIET", miete: "MIET", rental: "MIET", mietverwaltung: "MIET",
  weg: "WEG", weg_verwaltung: "WEG", hoa: "WEG",
};
// Zielfelder je Entität (für den Mapping-Assistenten): Pflicht + optional.
export const ENTITY_FIELDS: Record<string, { required: string[]; optional: string[] }> = {
  person: { required: ["firstName", "lastName"], optional: ["salutation", "email", "phone", "type", "note"] },
  property: { required: ["name", "street", "zip", "city"], optional: ["type", "management"] },
  unit: { required: ["property", "label"], optional: ["building", "type", "area", "rooms", "mea"] },
  reading: { required: ["meter", "date", "value"], optional: ["reason", "note"] },
};

export const ENTITY_SPEC: Record<string, ColSpec> = {
  person: PERSON_COLS,
  property: PROPERTY_COLS,
  unit: UNIT_COLS,
  reading: READING_COLS,
};

/** Nicht zugeordnete Pflichtfelder (cols[field] < 0). Leer = alles ok. */
export function missingRequired(entity: string, cols: Record<string, number>): string[] {
  const f = ENTITY_FIELDS[entity];
  if (!f) return ["__entity__"];
  return f.required.filter((k) => !(cols[k] >= 0));
}

export const UNIT_TYPE_MAP: Record<string, string> = {
  wohnung: "WOHNUNG", flat: "WOHNUNG", apartment: "WOHNUNG",
  zimmer: "ZIMMER", room: "ZIMMER", "wg-zimmer": "ZIMMER",
  gewerbe: "GEWERBE", commercial: "GEWERBE",
  stellplatz: "STELLPLATZ", parking: "STELLPLATZ", garage: "STELLPLATZ",
  keller: "KELLER", cellar: "KELLER",
  sonstiges: "SONSTIGES", other: "SONSTIGES",
};
