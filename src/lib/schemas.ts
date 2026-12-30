import { z } from "zod";
import { routing } from "@/i18n/routing";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";
import { normalizePostalAddress, postalAddressError } from "@/lib/postal-address";
import { parseSalutation } from "@/lib/greeting";
import { CONTRACT_KINDS } from "@/lib/contracts";
import { parseAccountChoice } from "@/lib/cost-account";
import { MEASURE_KINDS, MEASURE_TAX } from "@/lib/unit-file";

// notice: Ergebnis des Postausgangs (#79) für die Rückmeldung im Dialog
export type ActionState = { ok?: boolean; error?: string; notice?: "sent" | "queued" | "draft" | "failed"; info?: string };

const optionalStr = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined));

// Leerer Wert löscht (null), fehlendes Feld lässt unverändert
const clearableStr = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null));

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? new Date(v) : undefined));

// Dezimalzahl aus Formular/Import/API: akzeptiert "53.9" und "53,9"
// (Komma nur, wenn kein Punkt vorkommt, damit "1.000,5" nicht falsch gelesen wird).
export function parseDecimal(v: string): number {
  const s = v.trim().replace(/\s/g, "");
  if (s.includes(",") && s.includes(".")) return Number(s.replace(/\./g, "").replace(",", "."));
  return Number(s.replace(",", "."));
}

const optionalNum = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? parseDecimal(v) : undefined))
  .refine((v) => v === undefined || Number.isFinite(v), "Ungültige Zahl");

// MEA/Anteile: Dezimalzahl ≥ 0, auf 4 Nachkommastellen gerundet (#40).
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export const propertySchema = z.object({
  name: z.string().trim().min(1),
  street: z.string().trim().min(1),
  zip: z.string().trim().min(1),
  city: z.string().trim().min(1),
  type: z.enum(["WOHNEN", "GEWERBE", "GEMISCHT"]),
  management: z.enum(["MIET", "WEG"]),
  meaTotal: optionalNum
    .refine((v) => v === undefined || v > 0, "MEA-Summe muss größer 0 sein")
    .transform((v) => (v === undefined ? undefined : round4(v))),
  feeType: z.enum(["PAUSCHAL", "PRO_EINHEIT", "PROZENT", "KEINE"]),
  feeValue: optionalNum,
  // Eigentümer/Vermieter, wenn nicht der Mandant (#121); leer = Mandant ist selbst Vermieter
  landlordId: optionalStr.transform((v) => v ?? null),
  areaModel: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  totalArea: optionalNum,
  // Abrechnungszeitraum: Startmonat 1–12; leer = unverändert (Neuanlage: Januar)
  billingStartMonth: optionalNum
    .refine((v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 12), "Startmonat muss zwischen 1 und 12 liegen"),
  // Steuer (#103); leer = null, damit sich ein Wert auch wieder entfernen lässt
  buildYear: optionalNum.transform((v) => (v === undefined ? null : Math.trunc(v))),
  afaBasis: optionalNum.transform((v) => v ?? null),
  afaStart: optionalDate.transform((v) => v ?? null),
  afaRate: optionalNum.transform((v) => v ?? null),
  afaDegressive: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  // Kappungsgrenze § 558 Abs. 3 BGB (#155): 20 %, in Gebieten mit Verordnung 15 %
  rentCapPercent: z.union([z.literal("20"), z.literal("15"), z.literal(20), z.literal(15)]).optional().transform((v) => (v === undefined ? undefined : Number(v))),
});

export const buildingSchema = z.object({
  propertyId: z.string().min(1),
  name: z.string().trim().min(1),
});

// Beim Bearbeiten wird nur der Name geändert; propertyId sendet das Formular
// nicht mit (sonst „expected string, received undefined").
export const buildingUpdateSchema = buildingSchema.omit({ propertyId: true });

export const unitSchema = z.object({
  buildingId: z.string().min(1),
  label: z.string().trim().min(1),
  type: z.enum(["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"]),
  area: z
    .string()
    .transform(parseDecimal)
    .refine((v) => Number.isFinite(v) && v >= 0, "Ungültige Fläche"),
  rooms: optionalNum.refine((v) => v === undefined || v >= 0, "Ungültige Zimmerzahl"),
  heatingArea: optionalNum.refine((v) => v === undefined || v >= 0, "Ungültige Heizfläche"),
  mea: optionalNum
    .refine((v) => v === undefined || v >= 0, "MEA darf nicht negativ sein")
    .transform((v) => (v === undefined ? undefined : round4(v))),
  // nicht selbst vermietet: nicht in Belegung/Leerstand zählen (#138). Checkbox "on", API true/false
  excludeFromOccupancy: z.string().optional().transform((v) => v === "on" || v === "true"),
  // Wohnwertmerkmale für den Mietspiegel (Issue 04); leer löscht, fehlend lässt unverändert
  wohnlage: z.enum(["", "EINFACH", "MITTEL", "GUT"]).optional().transform((v) => (v === undefined ? undefined : v || null)),
  rentIndexAdjust: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? parseDecimal(v) : null))
    .refine((v) => v == null || (Number.isFinite(v) && Math.abs(v) <= 100), "Zu-/Abschlag: -100 bis 100 %"),
  rentIndexNote: clearableStr,
});

// Beim Bearbeiten ändert sich die Gebäude-Zuordnung nicht → buildingId nicht
// verlangen (sonst schlägt die Validierung fehl, weil das Edit-Formular es nicht
// mitsendet).
export const unitUpdateSchema = unitSchema.omit({ buildingId: true });

export const personSchema = z.object({
  // Vorname optional: Firmen, Behörden, Ehepaare („Eheleute Müller“) haben keinen
  firstName: z.string().trim().optional().default(""),
  lastName: z.string().trim().min(1),
  // Anrede (#170): Frau/Herr/divers/Firma, auch englisch; leer = keine Angabe
  salutation: optionalStr
    .refine((v) => v === undefined || parseSalutation(v) !== undefined, "Ungültige Anrede (Frau, Herr, divers oder Firma)")
    .transform((v) => (v ? parseSalutation(v) : undefined)),
  email: optionalStr,
  phone: optionalStr,
  type: z.enum(["MIETER", "EIGENTUEMER", "INTERESSENT", "HANDWERKER", "MAKLER", "BANK", "SONSTIGE"]),
  note: optionalStr,
  // Bankverbindung (#45): IBAN ohne Leerzeichen, groß geschrieben gespeichert
  iban: optionalStr
    .transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : undefined))
    .refine((v) => v === undefined || isValidIban(v), "Ungültige IBAN"),
  accountHolder: optionalStr,
  // Postanschrift ohne Namen (#58), versandfähig normalisiert und geprüft (#71)
  address: optionalStr
    .transform((v) => (v ? normalizePostalAddress(v).join("\n") : undefined))
    .superRefine((v, ctx) => {
      const err = v === undefined ? null : postalAddressError(v.split("\n"));
      if (err) ctx.addIssue({ code: "custom", message: err });
    }),
});

// IBAN-Prüfsumme (ISO 13616, mod 97).
export function isValidIban(raw: string): boolean {
  const s = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  let m = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const n = parseInt(c, 36);
    m = (n > 9 ? m * 100 + n : m * 10 + n) % 97;
  }
  return m === 1;
}

// Formular "" bzw. API null löscht, fehlendes Feld lässt unverändert
const nullableStr = z.string().trim().nullable().optional().transform((v) => (v === undefined ? undefined : v || null));
const nullableDate = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? new Date(v) : null))
  .refine((v) => !(v instanceof Date) || !Number.isNaN(v.getTime()), "Ungültiges Datum");

export const meterSchema = z.object({
  // Einheit oder, für Haupt- und Allgemeinzähler, das Objekt (#162)
  unitId: optionalStr,
  propertyId: optionalStr,
  // Gebäude eines Haupt-/Allgemeinzählers am Objekt; leer = ganzes Objekt
  buildingId: nullableStr,
  type: z.enum(["STROM", "GAS", "WASSER_KALT", "WASSER_WARM", "WAERME"]),
  serialNo: z.string().trim().min(1),
  // Funk-ID für Gateways (#146), Einbaudatum und Eichfrist (#145)
  radioId: nullableStr,
  installedAt: nullableDate,
  calibratedUntil: nullableDate,
  // Einbauort und Schlagworte (#162); Schlagworte als Liste oder kommagetrennt
  location: nullableStr,
  tags: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? undefined : [...new Set((Array.isArray(v) ? v : v.split(",")).map((x) => x.trim()).filter(Boolean))])),
});
export const meterCreateSchema = meterSchema.refine((m) => !!m.unitId !== !!m.propertyId, "Zähler gehört entweder zu einer Einheit oder direkt zum Objekt");
export const meterUpdateSchema = meterSchema.omit({ unitId: true, propertyId: true });

export const READING_REASONS = ["JAHRESABLESUNG", "MIETERWECHSEL", "EIGENTUEMERWECHSEL", "ZAEHLERTAUSCH", "ZWISCHENABLESUNG"] as const;

export const readingSchema = z.object({
  meterId: z.string().min(1),
  date: z.coerce.date(),
  value: z.coerce.number().nonnegative(),
  // Ablesegrund (#145)
  reason: z.preprocess((v) => (v === "" ? null : v), z.enum(READING_REASONS).nullable().optional()),
  note: nullableStr,
});

// Personenzahl in halben Schritten, z. B. ein Kleinkind als 0,5 (#278)
export const personsNum = z.coerce.number().min(0).multipleOf(0.5, "Personenzahl in Schritten von 0,5");

export const leaseCreateSchema = z.object({
  unitId: z.string().min(1),
  // Einzelperson für die REST-API (api-write); das Web-Formular nutzt personIds
  // (Mehrfachauswahl) und liest diese separat via FormData.getAll.
  personId: optionalStr,
  startDate: z.coerce.date(),
  endDate: optionalDate,
  rentCold: z.coerce.number().nonnegative(),
  personCount: personsNum,
  noticePeriodM: optionalNum,
  paymentReference: clearableStr,
  note: clearableStr,
});

export const leaseUpdateSchema = z.object({
  unitId: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: optionalDate,
  rentCold: z.coerce.number().nonnegative(),
  personCount: personsNum,
  noticePeriodM: optionalNum,
  paymentReference: clearableStr,
  note: clearableStr,
});

export const rentComponentSchema = z.object({
  leaseId: z.string().min(1),
  type: z.enum(["NEBENKOSTEN", "HEIZKOSTEN", "PAUSCHALE", "STELLPLATZ", "MODERNISIERUNG", "SONSTIGES"]),
  amount: z.coerce.number().nonnegative(),
  effectiveDate: optionalDate,
  endDate: optionalDate,
  note: optionalStr,
});

export const componentAdjustSchema = z.object({
  id: z.string().min(1),
  amount: z.coerce.number().nonnegative(),
  effectiveDate: z.string().trim().min(1, "Datum fehlt").transform((v) => new Date(v)),
});

export const rentAdjustmentSchema = z.object({
  leaseId: z.string().min(1),
  type: z.enum(["STAFFEL", "INDEX"]),
  effectiveDate: z.coerce.date(),
  newRentCold: z.coerce.number().nonnegative(),
  indexBase: optionalNum,
  indexNew: optionalNum,
  note: optionalStr,
});

// Mietminderung über REST/MCP (#265); Zeitraum und Höhe prüft reductionError
export const rentReductionSchema = z.object({
  leaseId: z.string("leaseId: erforderlich").min(1, "leaseId: erforderlich"),
  from: z.coerce.date("from: Beginn fehlt oder ist ungültig"),
  to: optionalDate.refine((v) => !v || !Number.isNaN(v.getTime()), "to: ungültiges Datum"),
  pct: optionalNum,
  amount: optionalNum,
  warm: z.enum(["true", "false"], "warm: true oder false erwartet").optional().transform((v) => v !== "false"),
  reason: optionalStr,
});

// Mieterhöhung mit Zustimmung (#155): Begründung Pflicht, Bezugsmiete für die Kappungsgrenze optional
export const rentIncreaseSchema = z.object({
  leaseId: z.string().min(1),
  effectiveDate: z.coerce.date(),
  newRentCold: z.coerce.number().positive(),
  reason: z.string().trim().min(1, "Begründung fehlt (z. B. Verweis auf den Mietspiegel)"),
  capBase: optionalNum,
  note: optionalStr,
});

export const depositSchema = z.object({
  leaseId: z.string().min(1),
  type: z.enum(["BAR", "BUERGSCHAFT", "VERPFAENDET", "KAUTIONSKONTO"]),
  amount: z.coerce.number().nonnegative(),
  accountId: optionalStr,
  interestRate: optionalNum,
  receivedDate: optionalDate,
  returnedDate: optionalDate,
  note: optionalStr,
});

// Kautionsabrechnung: Abzug (endgültig) oder Einbehalt (bis zur NK-Abrechnung)
export const depositDeductionSchema = z.object({
  depositId: z.string().min(1),
  kind: z.enum(["ABZUG", "EINBEHALT"]),
  label: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
});

export const renterSchema = z.object({
  leaseId: z.string().min(1),
  personId: z.string().min(1),
  moveIn: optionalDate,
  moveOut: optionalDate,
});

// Ein-/Auszug eines Mitmieters ändern; leeres Feld löscht das Datum
export const renterDatesSchema = z.object({
  id: z.string().min(1),
  moveIn: optionalDate.transform((v) => v ?? null),
  moveOut: optionalDate.transform((v) => v ?? null),
});

// Notiz (#89): Text als Editor-HTML, optional Objekt/Einheit/Person
export const noteSchema = z.object({
  title: z.string().trim().min(1),
  body: z.string().trim().default(""),
  pinned: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true" || v === "on"),
  propertyId: optionalStr,
  unitId: optionalStr,
  personId: optionalStr,
  contractId: optionalStr, // Notiz zu einem Vertrag
  leaseId: optionalStr, // Notiz zu einem Mietvertrag (#249)
});

// Personenzahl ab Datum im laufenden Vertrag (#90)
export const occupancySchema = z.object({
  leaseId: z.string().min(1),
  validFrom: z.coerce.date(),
  persons: personsNum,
});

export const accountSchema = z.object({
  name: z.string().trim().min(1),
  type: z.enum(["BANK", "KAUTION", "RUECKLAGE", "SACHKONTO"]),
  iban: optionalStr,
});

export const chargeSchema = z.object({
  leaseId: optionalStr,
  type: z.enum(["MIETE", "NEBENKOSTEN", "HAUSGELD", "KAUTION", "SONSTIGES"]),
  period: z.coerce.date(),
  dueDate: z.coerce.date(),
  amount: z.coerce.number(),
  description: optionalStr,
});

// Sollstellung korrigieren (#132): Vertrag und Art bleiben, Zahlungen und Mahnungen bleiben zugeordnet
export const chargeUpdateSchema = chargeSchema.pick({ period: true, dueDate: true, amount: true, description: true });

export const paymentSchema = z.object({
  chargeId: optionalStr,
  accountId: optionalStr,
  date: z.coerce.date(),
  amount: z.coerce.number(),
  direction: z.enum(["EINGANG", "AUSGANG"]),
  reference: optionalStr,
  // eigene ID aus dem Quellsystem (#111): ein zweiter Import mit derselben ID legt nichts neu an
  externalId: optionalStr,
});

export const mandateSchema = z.object({
  personId: z.string().min(1),
  iban: z.string().trim().min(1),
  mandateRef: z.string().trim().min(1),
  signedDate: z.coerce.date(),
});

// month als "YYYY-MM"
export const generateSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
});

export const costEntrySchema = z.object({
  propertyId: z.string().min(1),
  year: z.coerce.number().int().min(2000).max(2100),
  type: z.enum([
    "GRUNDSTEUER", "WASSER", "ENTWAESSERUNG", "HEIZUNG", "WARMWASSER", "AUFZUG",
    "STRASSENREINIGUNG", "MUELL", "GEBAEUDEREINIGUNG", "GARTENPFLEGE", "BELEUCHTUNG",
    "SCHORNSTEIN", "VERSICHERUNG", "HAUSWART", "KABEL", "INSTANDHALTUNG", "VERWALTUNG", "SCHULDZINSEN", "SONSTIGE",
    "ALLGEMEINSTROM", "WINTERDIENST",
  ]),
  // negativ = Gutschrift/Erstattung (#123)
  amount: z.coerce.number().refine(Number.isFinite, "Ungültige Zahl"),
  method: z.enum(["AREA", "UNITS", "PERSONS", "CONSUMPTION", "MEA", "CUSTOM", "HEATING_AREA", "ROOMS", "KEY"]),
  umlagefaehig: z.enum(["true", "false"]).transform((v) => v === "true"),
  subcommunityId: optionalStr, // nur Einheiten dieser Untergemeinschaft (#42)
  buildingId: optionalStr, // nur Einheiten dieses Gebäudes (Objekt mit mehreren Häusern)
  // CO2KostAufG (#125): CO2-Kosten € und Ausstoß kg/Jahr (nur Heizung/Warmwasser)
  co2Cost: optionalNum,
  co2Kg: optionalNum,
  // externe Abrechnung (#120), z. B. „ista“ vom 12.03.2026
  externalProvider: optionalStr,
  externalDate: optionalDate,
  // Leistungszeitraum (optional): anteilige Zuordnung zum Abrechnungszeitraum nach Tagen
  serviceStart: optionalDate,
  serviceEnd: optionalDate,
  // HeizkostenV-Verbrauchsanteil % (nur Heizung/Warmwasser). Leer → Mandanten-Standard.
  consumptionSharePct: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Math.min(100, Math.max(0, parseInt(v, 10))) : undefined)),
  note: optionalStr,
  internalNote: optionalStr, // nur intern, nicht in der Abrechnung (#267)
  accountId: optionalStr, // Konto aus dem Kontenplan (#202, #203); die Kostenart folgt dem Konto
  taxDeductible: optionalNum, // Werbungskosten Anlage V, z. B. Zinsanteil einer Kaufpreisrente (#205)
});

// Eigenes Konto im Kontenplan (#202), über REST/MCP anlegbar (#203)
export const costAccountSchema = z.object({
  number: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || Number.isInteger(v), "number: ganze Zahl erwartet"),
  name: z.string().trim().min(1, "name: darf nicht leer sein"),
  costType: costEntrySchema.shape.type,
  active: z.enum(["true", "false"]).optional().transform((v) => v !== "false"),
  // Vorgaben für neue Kostenpositionen (#206); leer = keine Vorgabe
  umlagefaehig: z.enum(["", "true", "false"]).optional().transform((v) => (v ? v === "true" : null)),
  method: z.enum(["", "AREA", "UNITS", "PERSONS", "CONSUMPTION", "MEA"]).optional().transform((v) => (v ? v : null)),
});

// Einzelbuchung einer Kostenposition (#204); externalId macht Importe wiederholbar
export const costBookingSchema = z.object({
  costEntryId: z.string().min(1),
  date: z.coerce.date(),
  amount: z.coerce.number().refine((v) => Number.isFinite(v) && v !== 0, "amount: Betrag ungleich 0 erwartet"),
  text: optionalStr,
  paymentId: optionalStr,
  externalId: optionalStr,
});

export const ownerSchema = z.object({
  personId: z.string().min(1),
  unitId: z.string().min(1),
  share: z
    .union([z.number(), z.string()])
    .transform((v) => round4(typeof v === "number" ? v : parseDecimal(v)))
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 1000, "Anteil muss zwischen 0 und 1000 ‰ liegen"),
});

export const areaAllocationSchema = z.object({
  propertyId: z.string().min(1),
  leaseId: optionalStr,
  personId: optionalStr,
  label: optionalStr,
  area: z.coerce.number().nonnegative(),
  pricePerSqm: optionalNum,
  outdoor: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  from: z.coerce.date(),
  to: optionalDate,
});

export const economicPlanSchema = z.object({
  propertyId: z.string().min(1),
  year: z.coerce.number().int().min(2000).max(2100),
  totalAmount: z.coerce.number().nonnegative(),
  note: optionalStr,
});

export const reserveSchema = z.object({
  propertyId: z.string().min(1),
  name: z.string().trim().min(1),
  subcommunityId: optionalStr, // Untergemeinschaft (#42), leer = Gesamt-WEG
});

export const subcommunitySchema = z.object({
  propertyId: z.string().min(1),
  name: z.string().trim().min(1),
});

export const reserveTxSchema = z.object({
  reserveId: z.string().min(1),
  date: z.coerce.date(),
  amount: z.coerce.number(),
  note: optionalStr,
});

export const meetingCreateSchema = z.object({
  propertyId: z.string().min(1),
  title: z.string().trim().min(1),
  date: z.coerce.date(),
  location: optionalStr,
  status: z.enum(["GEPLANT", "DURCHGEFUEHRT"]),
});

export const meetingUpdateSchema = z.object({
  title: z.string().trim().min(1),
  date: z.coerce.date(),
  location: optionalStr,
  status: z.enum(["GEPLANT", "DURCHGEFUEHRT"]),
  protocol: optionalStr,
});

export const agendaSchema = z.object({
  meetingId: z.string().min(1),
  title: z.string().trim().min(1),
  description: optionalStr,
});

export const setupSchema = z.object({
  tenantName: z.string().trim().min(1),
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  locale: z.enum(routing.locales),
  brandColor: optionalStr,
  // optionales erstes Objekt
  propertyName: optionalStr,
  propertyStreet: optionalStr,
  propertyZip: optionalStr,
  propertyCity: optionalStr,
  // Datenübernahme nach der ersten Anmeldung (Quellsystem, leer = keine)
  importSystem: optionalStr,
});

export const brandingSchema = z.object({
  brandColor: optionalStr,
});

export const insuranceSchema = z.object({
  propertyId: z.string().min(1),
  type: z.enum(["GEBAEUDE", "HAFTPFLICHT", "GLAS", "ELEMENTAR", "RECHTSSCHUTZ", "SONSTIGES"]),
  insurer: z.string().trim().min(1),
  policyNo: optionalStr,
  premium: z.coerce.number().nonnegative(),
  startDate: optionalDate,
  endDate: optionalDate,
  note: optionalStr,
});

export const propertyTaxSchema = z.object({
  propertyId: z.string().min(1),
  aktenzeichen: optionalStr,
  grundsteuerwert: optionalNum,
  messbetrag: optionalNum,
  hebesatz: optionalNum,
  note: optionalStr,
});

// Grundbuch und Erwerb: leere Felder löschen den Wert (Bearbeiten), fehlende bleiben unverändert
const clearableNum = z
  .string()
  .trim()
  .nullable()
  .optional()
  // „75.000“ = fünfundsiebzigtausend (Tausenderpunkte), „53.9“ bleibt 53,9
  .transform((v) => (v === undefined ? undefined : v ? parseDecimal(/^\d{1,3}(\.\d{3})+$/.test(v.replace(/\s/g, "")) ? v.replace(/\./g, "") : v) : null))
  .refine((v) => v == null || Number.isFinite(v), "Ungültige Zahl");

export const landParcelSchema = z.object({
  propertyId: z.string().min(1),
  court: nullableStr,
  district: nullableStr,
  sheet: nullableStr,
  entryNo: nullableStr,
  gemarkung: nullableStr,
  flur: nullableStr,
  parcel: nullableStr,
  use: nullableStr,
  area: clearableNum,
  landValue: clearableNum,
  landValueDate: nullableDate,
  landValueZone: nullableStr,
});

export const landRegisterEntrySchema = z.object({
  propertyId: z.string().min(1),
  section: z.enum(["ABT2", "ABT3"]),
  entryNo: nullableStr,
  kind: z.string().trim().min(1, "Art angeben"),
  beneficiary: nullableStr,
  amount: clearableNum,
  currency: z.enum(["EUR", "DM"]).default("EUR"),
  registeredAt: nullableDate,
  deletedAt: nullableDate,
  note: nullableStr,
  documentId: nullableStr,
});

export const acquisitionSchema = z.object({
  propertyId: z.string().min(1),
  type: z.enum(["KAUF", "SCHENKUNG", "UEBERTRAGUNG", "ERBSCHAFT", "ZWANGSVERSTEIGERUNG", "SONSTIGES"]).nullable().optional()
    .or(z.literal("").transform(() => null)),
  notary: nullableStr,
  deedNo: nullableStr,
  deedDate: nullableDate,
  possessionDate: nullableDate,
  documentId: nullableStr,
  note: nullableStr,
});

export const templateSchema = z.object({
  category: z.enum(["ANSCHREIBEN", "ABRECHNUNG", "MAHNUNG", "VERTRAG", "PROTOKOLL", "SONSTIGES"]),
  name: z.string().trim().min(1),
  subject: optionalStr,
  body: z.string().trim().min(1),
});

export const customFieldDefSchema = z.object({
  entity: z.enum(["PROPERTY", "UNIT", "PERSON", "LEASE"]),
  key: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z0-9_]+$/, "Nur Kleinbuchstaben, Ziffern, Unterstrich"),
  label: z.string().trim().min(1),
});

export const taskSchema = z.object({
  title: z.string().trim().min(1),
  dueDate: optionalDate,
});

export const appointmentSchema = z.object({
  title: z.string().trim().min(1),
  type: z.enum(["BESICHTIGUNG", "VERSAMMLUNG", "WARTUNG", "FRIST", "SONSTIGES"]),
  start: z.coerce.date(),
  end: optionalDate,
  location: optionalStr,
  propertyId: optionalStr,
  note: optionalStr,
});

// Eine oder mehrere Adressen, komma-/semikolongetrennt.
const emailList = z
  .string()
  .trim()
  .refine((v) => v.split(/[,;]/).every((e) => /.+@.+\..+/.test(e.trim())), "Ungültige E-Mail-Adresse");

export const emailSchema = z.object({
  toAddress: emailList,
  cc: optionalStr,
  bcc: optionalStr,
  subject: z.string().trim().min(1),
  body: z.string().trim().min(1),
});

const roleEnum = z.enum(["ADMIN", "VERWALTER", "BUCHHALTUNG", "BEIRAT", "EIGENTUEMER", "MIETER", "HANDWERKER"]);

export const userCreateSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: z.string().min(MIN_PASSWORD_LENGTH),
  role: roleEnum,
  personId: optionalStr,
});

export const userEditSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  role: roleEnum,
  personId: optionalStr,
});

export const DOCUMENT_CATEGORIES = ["VERTRAG", "RECHNUNG", "ERECHNUNG", "PROTOKOLL", "ABRECHNUNG", "EMAIL_ANHANG", "BRIEF", "BESCHEINIGUNG", "TEILUNGSERKLAERUNG", "FOTO", "GRUNDRISS", "ENERGIEAUSWEIS", "ANGEBOT", "SONSTIGES"] as const;

export const documentEditSchema = z.object({
  name: z.string().trim().min(1),
  category: z.enum(DOCUMENT_CATEGORIES),
  propertyId: optionalStr,
  unitId: optionalStr,
  personId: optionalStr,
});

export const contractorSchema = z.object({
  name: z.string().trim().min(1),
  trade: z.string().trim().min(1),
  email: optionalStr,
  phone: optionalStr,
  address: optionalStr,
  website: optionalStr,
  bankName: optionalStr,
  note: optionalStr,
});

const ticketBase = {
  title: z.string().trim().min(1),
  description: optionalStr,
  category: z.enum(["STOERUNG", "SCHADEN", "WARTUNG", "RECHNUNG", "VERTRAG", "SONSTIGES"]),
  priority: z.enum(["NIEDRIG", "MITTEL", "HOCH"]),
  propertyId: optionalStr,
  unitId: optionalStr,
  contractorId: optionalStr,
  assigneeId: optionalStr,
  dueDate: optionalDate,
  reminderDate: optionalDate,
};

export const ticketCreateSchema = z.object(ticketBase);
export const ticketUpdateSchema = z.object({
  ...ticketBase,
  status: z.enum(["OFFEN", "IN_ARBEIT", "WARTEND", "ERLEDIGT"]),
  // Handwerkertermin (#100): datetime-local ohne Zeitzone, wie eingegeben als UTC (siehe wallTime)
  visitAt: z.string().trim().optional().transform((v) => (v ? new Date(/T\d\d:\d\d$/.test(v) ? `${v}:00Z` : v) : undefined)),
  reporterMessage: optionalStr, // Nachricht an den Melder (#100)
});

export const ticketTimeSchema = z.object({
  id: z.string().min(1),
  minutes: z.coerce.number().int().positive(),
});

export const maintenanceSchema = z.object({
  propertyId: z.string().min(1),
  contractorId: optionalStr,
  title: z.string().trim().min(1),
  intervalMonths: z.coerce.number().int().positive(),
  nextDue: z.coerce.date(),
  note: optionalStr,
});

export const resolutionSchema = z.object({
  propertyId: z.string().min(1),
  meetingId: optionalStr,
  title: z.string().trim().min(1),
  text: z.string().trim().min(1),
  date: z.coerce.date(),
  result: z.enum(["ANGENOMMEN", "ABGELEHNT", "VERTAGT"]),
  votesYes: z.coerce.number().int().min(0),
  votesNo: z.coerce.number().int().min(0),
  votesAbstain: z.coerce.number().int().min(0),
  subcommunityId: optionalStr, // Beschluss einer Untergemeinschaft (#42)
});

// Eingaben für REST/MCP zu Vorgängen, deren Dialoge das Formular selbst lesen
export const propertyApiSchema = propertySchema.extend({
  purchasePrice: optionalNum.transform((v) => v ?? null),
  purchaseCosts: optionalNum.transform((v) => v ?? null),
  purchaseDate: optionalDate.transform((v) => v ?? null),
});

const clearableInt = (min: number, max: number) =>
  clearableNum.refine((v) => v == null || (Number.isInteger(v) && v >= min && v <= max), `Ganze Zahl ${min}–${max}`);

export const contractApiSchema = z.object({
  kind: z.enum(CONTRACT_KINDS),
  name: z.string().trim().min(1),
  propertyId: nullableStr,
  contractorId: nullableStr,
  customerNo: nullableStr,
  contractNo: nullableStr,
  iban: nullableStr.transform((v) => (v ? v.replace(/\s/g, "").toUpperCase() : v)),
  amount: clearableNum,
  interval: clearableInt(1, 120),
  startDate: nullableDate,
  endDate: nullableDate,
  noticeMonths: clearableInt(0, 120),
  // type:<KOSTENART> oder acc:<Konto-ID>
  accountChoice: nullableStr.refine((v) => v == null || !!parseAccountChoice(v), "accountChoice: type:<Kostenart> oder acc:<Konto-ID>"),
  note: nullableStr,
  active: z.enum(["true", "false"]).optional().transform((v) => (v === undefined ? undefined : v === "true")),
});

export const measureSchema = z.object({
  propertyId: optionalStr,
  unitId: optionalStr,
  title: z.string().trim().min(1).max(200),
  kind: z.enum(MEASURE_KINDS),
  component: optionalStr,
  startDate: z.coerce.date(),
  endDate: optionalDate,
  contractorId: optionalStr,
  ticketId: optionalStr,
  tax: z.enum(MEASURE_TAX).default("SOFORT"),
  spreadYears: z.coerce.number().int().optional(),
  modernization: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true" || v === "on" || v === "1"),
  note: optionalStr,
});

export const measureUpdateSchema = measureSchema.omit({ propertyId: true, unitId: true });

export const measureCostSchema = z.object({
  measureId: z.string().min(1),
  date: z.coerce.date(),
  amount: z.coerce.number().positive(),
  note: optionalStr,
});

export const measureCommentSchema = z.object({
  measureId: z.string().min(1),
  date: z.coerce.date(),
  text: z.string().trim().min(1).max(5000),
});

export const loanApiSchema = z.object({
  propertyId: z.string().min(1),
  lender: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
  interestRate: z.coerce.number().min(0).max(100).default(0),
  monthlyPayment: z.coerce.number().nonnegative().default(0),
  startDate: z.coerce.date(),
  fixedUntil: nullableDate,
  note: nullableStr,
});
