import * as data from "@/lib/api-data";
import { getDocumentText } from "@/lib/document-text";

// Nachschlage-Werkzeuge des KI-Assistenten: nur lesen, nur der eigene Mandant. Kontonummern und
// interne IDs gehen nicht an das Modell. Beschreibungen auf Englisch, damit sie die Antwortsprache nicht prägen.

export type AiSource = { id: string; name: string };
type Ctx = { tenantId: string; sources: Map<string, AiSource> };
type Args = Record<string, unknown>;
type Tool = { description: string; parameters?: Record<string, object>; required?: string[]; run: (c: Ctx, a: Args) => Promise<unknown> };

const MAX_PAYMENTS = 150;
/** Obergrenze je Werkzeug-Ergebnis, damit der Kontext des Modells reicht. */
export const MAX_RESULT_CHARS = 40_000;

const str = (description: string) => ({ type: "string", description });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const round = (n: number) => Math.round(n * 100) / 100;

const TOOLS: Record<string, Tool> = {
  list_properties: { description: "Properties with address and number of units.", run: (c) => data.listProperties(c.tenantId) },
  list_units: { description: "Units (flats, commercial, parking) with property, area and rooms.", run: (c) => data.listUnits(c.tenantId) },
  list_leases: { description: "Leases with unit, tenants, net rent, monthly components, start and end date.", run: (c) => data.listLeases(c.tenantId) },
  list_open_items: { description: "Unpaid or partly paid charges: who owes how much, and since when.", run: (c) => data.listOpenItems(c.tenantId) },
  list_charges: { description: "All rent and other charges (what was due) with due date and amount.", run: (c) => data.listCharges(c.tenantId) },
  list_payments: {
    description: `Bank payments, newest first, with totals of all matches. At most ${MAX_PAYMENTS} are listed: filter by date and text.`,
    parameters: { from: str("first date, YYYY-MM-DD"), to: str("last date, YYYY-MM-DD"), text: str("part of the payer, payee, reference or note") },
    run: async (c, a) => {
      const [from, to, q] = [text(a.from), text(a.to), text(a.text).toLowerCase()];
      const rows = (await data.listPayments(c.tenantId)).filter(
        (p) =>
          (!from || (p.date ?? "") >= from) &&
          (!to || (p.date ?? "") <= to) &&
          (!q || [p.counterparty, p.reference, p.note].some((v) => v?.toLowerCase().includes(q))),
      );
      const byDirection: Record<string, number> = {};
      for (const p of rows) byDirection[p.direction] = round((byDirection[p.direction] ?? 0) + Number(p.amount));
      return { count: rows.length, totalByDirection: byDirection, truncated: rows.length > MAX_PAYMENTS, payments: rows.slice(0, MAX_PAYMENTS) };
    },
  },
  list_costs: { description: "Operating costs per property and year.", run: (c) => data.listCosts(c.tenantId) },
  list_insurances: { description: "Insurance policies: type, insurer, policy number, premium, term. The cover itself is in the policy document.", run: (c) => data.listInsurances(c.tenantId) },
  list_maintenance_contracts: { description: "Maintenance contracts with the next due date.", run: (c) => data.listMaintenanceContracts(c.tenantId) },
  list_tickets: { description: "Tickets (defects, requests) with status and priority.", run: (c) => data.listTickets(c.tenantId) },
  list_tasks: { description: "Tasks with due date and status.", run: (c) => data.listTasks(c.tenantId) },
  list_appointments: { description: "Calendar appointments.", run: (c) => data.listAppointments(c.tenantId) },
  list_meters: { description: "Meters with their readings.", run: (c) => data.listMeters(c.tenantId) },
  find_documents: {
    description:
      "Documents (contracts, policies, invoices, minutes, statements) with id. Without words: all of them. With words: only documents whose name or text contains at least one, best match first, with a snippet. Use word stems in the language of the documents; call it without words first if you do not know that language.",
    parameters: { words: { type: "array", items: { type: "string" }, description: "up to 6 single words" } },
    run: async (c, a) => {
      const words = (Array.isArray(a.words) ? a.words : []).map(text).filter((w) => w.length > 2).slice(0, 6);
      const hits = new Map<string, { documentId: string; name: string; category: string; property: string | null; added: string | null; matches: number; snippets: string[] }>();
      for (const q of words.length ? words : [undefined]) {
        for (const d of await data.listDocuments(c.tenantId, { q })) {
          const h = hits.get(d.id) ?? { documentId: d.id, name: d.name, category: d.category, property: d.property, added: d.createdAt, matches: 0, snippets: [] };
          h.matches++;
          const snippet = (d as { snippet?: string | null }).snippet;
          if (snippet) h.snippets.push(snippet);
          hits.set(d.id, h);
        }
      }
      return [...hits.values()].sort((x, y) => y.matches - x.matches);
    },
  },
  read_document: {
    description: "Text of one document, documentId from find_documents. Tables lose their columns in this text.",
    parameters: { documentId: str("documentId from find_documents") },
    required: ["documentId"],
    run: async (c, a) => {
      const d = await getDocumentText(c.tenantId, text(a.documentId), MAX_RESULT_CHARS - 2_000);
      if (!d) throw new Error("document not found");
      if (d.pages.length === 0) return { name: d.name, note: "This document has no readable text (scan)." };
      c.sources.set(d.id, { id: d.id, name: d.name });
      return { name: d.name, truncated: "truncated" in d, pages: d.pages };
    },
  },
};

/** Leere Werte, Kontonummern und interne IDs entfernen (documentId bleibt, sie wird zum Lesen gebraucht). */
export function forModel(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(forModel);
  if (v === null || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k, x]) => x !== null && x !== undefined && x !== "" && !/iban/i.test(k) && (k === "documentId" || !/^id$|Ids?$/.test(k)))
      .map(([k, x]) => [k, forModel(x)]),
  );
}

export const AI_TOOLS = Object.entries(TOOLS).map(([name, t]) => ({
  type: "function" as const,
  function: { name, description: t.description, parameters: { type: "object", properties: t.parameters ?? {}, required: t.required ?? [] } },
}));

/** Ein Werkzeug ausführen; Fehler gehen als Text an das Modell, damit es anders weitersuchen kann. */
export async function runAiTool(ctx: Ctx, name: string, args: string): Promise<string> {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!tool) return `Error: unknown tool ${name}`;
  try {
    const out = JSON.stringify(forModel(await tool.run(ctx, JSON.parse(args || "{}") as Args)));
    return out.length > MAX_RESULT_CHARS ? `${out.slice(0, MAX_RESULT_CHARS)} … (truncated)` : out;
  } catch (e) {
    return `Error: ${e instanceof Error ? e.message : "failed"}`;
  }
}
