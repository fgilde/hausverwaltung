// Datenübernahme aus anderen Systemen: Zielfelder, Erkennung der Spalten und Werte-Parser.
// Eine Zeile kann Objekt, Einheit, Person und Vertrag zugleich enthalten (Mieterliste) oder nur einen Teil
// davon (Objektliste, Adressliste). Was zugeordnet ist, wird übernommen.

export const FIELD_GROUPS = {
  property: ["propertyRef", "propertyName", "propertyStreet", "propertyZip", "propertyCity", "propertyType", "management"],
  unit: ["building", "unitLabel", "unitType", "area", "rooms", "mea"],
  person: ["personRef", "salutation", "firstName", "lastName", "fullName", "company", "email", "phone", "personStreet", "personZip", "personCity", "iban", "accountHolder", "personType", "note"],
  lease: ["leaseStart", "leaseEnd", "rentCold", "prepayNk", "prepayHk", "deposit", "personCount"],
} as const;
export type FieldGroup = keyof typeof FIELD_GROUPS;
export type MigrateField = (typeof FIELD_GROUPS)[FieldGroup][number];
export const ALL_FIELDS: MigrateField[] = Object.values(FIELD_GROUPS).flat();
export type Mapping = Partial<Record<MigrateField, number>>;

/** Spaltenname vergleichbar machen: klein, Umlaute aufgelöst, nur Buchstaben und Ziffern. */
export function normHeader(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

// Eindeutige Spaltennamen je Feld (normalisiert). Mehrdeutige Namen (Name, Straße, PLZ, Ort, Nr, Art)
// stehen unten in GENERIC und werden nach dem Inhalt der Tabelle verteilt.
const ALIASES: Record<MigrateField, string[]> = {
  propertyRef: ["objektnr", "objektnummer", "objnr", "objektid", "liegenschaftsnr", "liegenschaftsnummer", "liegenschaftid", "wirtschaftseinheit", "wenr", "verwaltungseinheit", "hausnummerintern", "gebidq", "propertyid", "objektkennung"],
  propertyName: ["objekt", "objektname", "objektbezeichnung", "liegenschaft", "liegenschaftsname", "immobilie", "anwesen", "property", "propertyname", "wohnanlage"],
  propertyStreet: ["objektstrasse", "objektstr", "objektadresse", "objektanschrift", "liegenschaftsstrasse", "hausanschrift", "lagestrasse"],
  propertyZip: ["objektplz", "liegenschaftsplz", "lageplz"],
  propertyCity: ["objektort", "liegenschaftsort", "lageort", "gemname", "gemnamepost"],
  propertyType: ["objektart", "objekttyp", "objekttype", "gebaeudeart"],
  management: ["verwaltungsart", "verwaltung", "verwaltungstyp", "management"],
  building: ["gebaeude", "hauseingang", "eingang", "haus", "building", "gebaeudeteil"],
  unitLabel: ["einheit", "einheitnr", "einheitennr", "einheitennummer", "einheitsnummer", "wohnung", "wohnungsnr", "wohnungsnummer", "whg", "whgnr", "mieteinheit", "mieteinheitnr", "me", "menr", "top", "unit", "label", "intwhgnr", "wohneinheit", "verwaltungseinheitnr", "venr", "einheitbezeichnung"],
  unitType: ["einheitart", "einheitenart", "einheitentyp", "einheittyp", "wohnungsart", "nutzungsart", "nutzung", "unittype"],
  area: ["flaeche", "wohnflaeche", "wfl", "wohnfl", "qm", "m2", "groesse", "nutzflaeche", "area", "wohnflaechem2", "flaecheqm", "flaechem2", "mietflaeche"],
  rooms: ["zimmer", "zimmeranzahl", "zimmerzahl", "raeume", "anzahlzimmer", "anzahlraeume", "rooms", "wohnraumz"],
  mea: ["mea", "miteigentumsanteil", "miteigentumsanteile", "meanteil", "anteil", "anteile", "tausendstel", "meatausendstel"],
  personRef: ["mieternr", "mieternummer", "kundennr", "kundennummer", "adressnr", "adressnummer", "adressid", "adressenlfn", "personennr", "personennummer", "personid", "kontaktid", "kontaktnr", "debitor", "debitorennr", "debitorennummer", "eigentuemernr", "eigentuemernummer", "partnernr"],
  salutation: ["anrede", "salutation"],
  firstName: ["vorname", "firstname", "vornamen", "wohnvorname1", "rufname"],
  lastName: ["nachname", "familienname", "lastname", "zuname", "wohnname1", "surname"],
  fullName: ["mieter", "mietername", "eigentuemer", "eigentuemername", "bewohner", "nameundvorname", "namevorname", "vollername", "vollstaendigername", "fullname", "name1", "kontakt", "kontaktname", "nutzer", "nutzername", "vertragspartner"],
  company: ["firma", "firmenname", "company", "companyname", "unternehmen", "name2", "bezugspersfirma"],
  email: ["email", "mail", "emailadresse", "email1"],
  phone: ["telefon", "tel", "telefonnummer", "telefon1", "telefonprivat", "mobil", "handy", "mobiltelefon", "phone", "telephone", "mobile", "rufnummer"],
  personStreet: ["mieterstrasse", "postanschrift", "zustellstrasse", "strz", "anschriftstrasse", "wohnstrasse", "korrespondenzstrasse"],
  personZip: ["mieterplz", "zustellplz", "plzz", "postalcode"],
  personCity: ["mieterort", "zustellort", "ortsnamez", "wohnort"],
  iban: ["iban", "bankverbindung", "kontoiban"],
  accountHolder: ["kontoinhaber", "inhaber", "accountholder"],
  personType: ["rolle", "personenart", "kontaktart", "kontakttyp", "kontaktgruppe", "gruppe", "adressart", "adresstyp"],
  note: ["bemerkung", "bemerkungen", "notiz", "notizen", "anmerkung", "hinweis", "note", "kommentar", "memo"],
  leaseStart: ["mietbeginn", "vertragsbeginn", "einzug", "einzugsdatum", "einzugam", "beginn", "mietvertragvon", "vertragvon", "mietvertragsbeginn", "von", "seit", "leasestart", "startdate", "nutzungsbeginn"],
  leaseEnd: ["mietende", "vertragsende", "auszug", "auszugsdatum", "auszugam", "ende", "mietvertragbis", "vertragbis", "mietvertragsende", "bis", "leaseend", "enddate", "nutzungsende"],
  rentCold: ["kaltmiete", "nettokaltmiete", "nettomiete", "grundmiete", "miete", "sollmiete", "wohnmiet", "nkm", "mietzins", "rentcold", "rent", "kaltmieteeur"],
  prepayNk: ["nebenkosten", "nk", "nkvorauszahlung", "nkvz", "betriebskosten", "bk", "bkvorauszahlung", "bkvz", "nebenkostenvorauszahlung", "betriebskostenvorauszahlung", "vorauszahlung", "vorauszahlungnk", "vorauszahlungbk"],
  prepayHk: ["heizkosten", "hk", "hkvorauszahlung", "hkvz", "heizkostenvorauszahlung", "vorauszahlunghk", "heizungvorauszahlung"],
  deposit: ["kaution", "kautionsbetrag", "mietsicherheit", "mietkaution", "deposit", "sicherheit"],
  personCount: ["personen", "personenzahl", "anzahlpersonen", "personenanzahl", "wohnanzbew", "bewohnerzahl", "haushaltsgroesse"],
};

// Mehrdeutige Spaltennamen: [Feld in einer Personentabelle, Feld mit Objekt/Einheit in der Zeile]
const GENERIC: Record<string, [MigrateField, MigrateField]> = {
  strasse: ["personStreet", "propertyStreet"],
  str: ["personStreet", "propertyStreet"],
  street: ["personStreet", "propertyStreet"],
  adresse: ["personStreet", "propertyStreet"],
  anschrift: ["personStreet", "propertyStreet"],
  strassehausnummer: ["personStreet", "propertyStreet"],
  strasseundhausnummer: ["personStreet", "propertyStreet"],
  plz: ["personZip", "propertyZip"],
  postleitzahl: ["personZip", "propertyZip"],
  zip: ["personZip", "propertyZip"],
  ort: ["personCity", "propertyCity"],
  stadt: ["personCity", "propertyCity"],
  city: ["personCity", "propertyCity"],
  nr: ["personRef", "unitLabel"],
  nummer: ["personRef", "unitLabel"],
  id: ["personRef", "propertyRef"],
  art: ["personType", "unitType"],
  typ: ["personType", "unitType"],
  type: ["personType", "unitType"],
};

/**
 * Spalten den Zielfeldern zuordnen. Erst die eindeutigen Namen, dann die mehrdeutigen: enthält die
 * Tabelle Objekt- oder Einheitenspalten, gehören „Straße/PLZ/Ort“ zum Objekt, sonst zur Person.
 */
export function suggestMapping(header: string[]): Mapping {
  const h = header.map(normHeader);
  const out: Mapping = {};
  const used = new Set<number>();
  for (const field of ALL_FIELDS) {
    const i = h.findIndex((x, idx) => !used.has(idx) && ALIASES[field].includes(x));
    if (i >= 0) {
      out[field] = i;
      used.add(i);
    }
  }
  const has = (g: FieldGroup) => FIELD_GROUPS[g].some((f) => out[f] !== undefined);
  // "Name": mit Personen- oder Vertragsspalten der Mensch (neben "Vorname" der Nachname), sonst das Objekt.
  // "Bezeichnung": das Objekt, in einer Einheitenliste die Einheit.
  for (const [i, x] of h.entries()) {
    if (used.has(i) || (x !== "name" && x !== "bezeichnung")) continue;
    const field: MigrateField =
      x === "name"
        ? has("person") || has("lease") || out.propertyName !== undefined ? (out.firstName !== undefined ? "lastName" : "fullName") : "propertyName"
        : out.propertyName === undefined && out.unitLabel === undefined && !(out.propertyRef !== undefined && has("unit")) ? "propertyName" : "unitLabel";
    if (out[field] !== undefined) continue;
    out[field] = i;
    used.add(i);
  }
  // Personentabelle: Personenspalten, aber weder Einheit noch Vertrag noch Objekt
  const personOnly = has("person") && !has("unit") && !has("lease") && !has("property");
  for (const [i, x] of h.entries()) {
    const g = GENERIC[x];
    if (!g || used.has(i)) continue;
    const field = personOnly ? g[0] : g[1];
    if (out[field] !== undefined) continue;
    out[field] = i;
    used.add(i);
  }
  return out;
}

/** "Nachname, Vorname" oder "Vorname Nachname" → Teile. Firmen (GmbH, AG …) bleiben als Nachname zusammen. */
export function splitName(full: string): { firstName: string; lastName: string } {
  const s = full.trim().replace(/\s+/g, " ");
  if (s.includes(",")) {
    const [last, ...rest] = s.split(",");
    return { firstName: rest.join(",").trim(), lastName: last.trim() };
  }
  if (/\b(gmbh|ag|kg|ohg|gbr|ug|e\.?\s?v\.?|mbh|se|ltd|inc|stiftung|genossenschaft|eg)\b/i.test(s)) return { firstName: "", lastName: s };
  const parts = s.replace(/^(herr|frau|herrn|familie|eheleute|dr\.?|prof\.?)\s+/i, "").split(" ");
  if (parts.length < 2) return { firstName: "", lastName: parts[0] ?? "" };
  // Namenszusätze gehören zum Nachname: "Anna von der Heide"
  let cut = parts.length - 1;
  while (cut > 1 && /^(von|van|de|der|den|zu|zur|vom|del|della|di|da|le|la)$/i.test(parts[cut - 1])) cut--;
  return { firstName: parts.slice(0, cut).join(" "), lastName: parts.slice(cut).join(" ") };
}

/** Datum aus dem Export: TT.MM.JJJJ, TT.MM.JJ, JJJJ-MM-TT (auch mit Uhrzeit), TT/MM/JJJJ, Excel-Seriennummer. */
export function parseImportDate(v: string | undefined): Date | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  const mk = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d && y >= 1900 && y <= 2200 ? dt : null;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return mk(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})(?: .*)?$/.exec(s);
  if (m) return mk(m[3].length === 2 ? (+m[3] < 70 ? 2000 : 1900) + +m[3] : +m[3], +m[2], +m[1]);
  // Excel zählt Tage ab 30.12.1899; ganze Zahl im plausiblen Bereich (1955–2119)
  if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 86_400_000);
  return null;
}

/** Betrag bzw. Zahl aus dem Export ("1.234,56 €", "1'234.50", "65,5 m²"); leer oder ungültig → null. */
export function parseImportNumber(v: string | undefined): number | null {
  const s = (v ?? "").trim().replace(/\s|'|’|€|₴|грн\.?|EUR|CHF|UAH|m²|m2|qm|%/gi, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : null;
}

// Quellsysteme: bestimmen nur die Hinweise zum Export (messages: migrate.system.<key>.*) und die
// erlaubten Dateitypen. Die Spalten werden bei allen gleich erkannt und bleiben von Hand änderbar.
export const SOURCE_SYSTEMS = [
  "domus1000", "domus4000", "immoware24", "wincasa", "powerhaus", "lexware", "hausperfekt", "karthago",
  "objego", "immocloud", "vermietet", "wiso", "scalara", "impower", "casavi", "zensus", "excel", "other",
] as const;
export type SourceSystem = (typeof SOURCE_SYSTEMS)[number];
export const isSourceSystem = (v: string): v is SourceSystem => (SOURCE_SYSTEMS as readonly string[]).includes(v);
