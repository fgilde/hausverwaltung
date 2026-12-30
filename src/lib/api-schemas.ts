import { z } from "zod";
import * as S from "@/lib/schemas";
import { DEFAULT_METHODS } from "@/lib/cost-account";
import { LOCATIONS } from "@/lib/rent-index";

// Eingaben, die es in der Oberfläche in eigenen Dialogen gibt, über REST/MCP aber am Datensatz selbst.
// Grundlage bleiben die Schemas der Formulare. Leere Werte (null, "") behandelt api-write vor dem Prüfen.

const text = z.string().trim();
const num = text.transform(S.parseDecimal).refine(Number.isFinite, "Zahl erwartet");
const pct = (min: number) => z.coerce.number().int().min(min).max(100);
const date = z.coerce.date();
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const s35aKind = z.enum(["DIENSTLEISTUNG", "HANDWERKER"]);
const indexDate = text.transform((v) => new Date(`${v.length === 7 ? `${v}-01` : v}T00:00:00Z`)).refine((v) => !Number.isNaN(+v), "JJJJ-MM erwartet");

export const propertyApi = S.propertyApiSchema.extend({ wohnlage: z.enum(LOCATIONS).optional() });
export const unitApi = S.unitSchema.extend({ listingText: text.optional() });
export const leaseCreateApi = S.leaseCreateSchema.extend({ indexBase: num.optional(), indexBaseDate: indexDate.optional() });
export const occupancyApi = S.occupancySchema.extend({ note: text.optional() });
export const mandateApi = S.mandateSchema.extend({ active: bool.optional() });
export const costApi = S.costEntrySchema.extend({
  unitTypes: z.array(z.enum(["WOHNUNG", "ZIMMER", "GEWERBE", "STELLPLATZ", "KELLER", "SONSTIGES"])).optional(),
  s35aKind: s35aKind.optional(),
  s35aAmount: num.optional(),
  paymentId: text.optional(),
});
export const costAccountApi = S.costAccountSchema.extend({
  method: z.enum(DEFAULT_METHODS).optional(),
  method2: z.enum(DEFAULT_METHODS).optional(),
  share1Pct: pct(0).optional(),
  s35aKind: s35aKind.optional(),
  s35aPct: pct(1).optional(),
});
export const economicPlanApi = S.economicPlanSchema.extend({ subcommunityId: text.optional() });
export const measureCostApi = S.measureCostSchema.extend({ paymentId: text.optional() });
export const paymentApi = S.paymentSchema.extend({ contractId: text.optional(), counterparty: text.optional(), counterpartyIban: text.optional(), note: text.optional() });
export const taskApi = S.taskSchema.extend({ done: bool.optional() });
export const agendaUpdateApi = S.agendaSchema.omit({ meetingId: true }).extend({ position: z.coerce.number().int().min(1) });

/** Rechnungs- und Fotoangaben eines Dokuments; Name, Kategorie und Zuordnungen prüft documentPatch. */
export const documentExtraApi = z.object({
  invoiceNo: text, invoiceSeller: text, invoiceRef: text, invoiceBic: text,
  invoiceIban: text.transform((v) => v.replace(/\s/g, "").toUpperCase()).refine(S.isValidIban, "Ungültige IBAN"),
  invoiceCurrency: text.regex(/^[A-Z]{3}$/, "Währung als ISO-Kürzel, z. B. EUR"),
  invoiceTotal: num, invoiceDue: num,
  invoiceDate: date, invoiceDueDate: date, invoiceFrom: date, invoiceTo: date,
  invoiceDebit: bool,
  photoRoom: text.max(80), photoPhase: z.enum(["VORHER", "NACHHER"]), photoTakenAt: date, forListing: bool,
}).partial();
