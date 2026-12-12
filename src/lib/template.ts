import type { Currency } from "@/lib/currency";
import { money } from "@/lib/format";

// Vorlagen-/Serienbrief-Rendering: {{schluessel}} durch Kontextwerte ersetzen.

/**
 * Ersetzt {{key}} durch context[key]. Unbekannte Platzhalter bleiben stehen
 * (damit fehlende Daten sichtbar sind, nicht still verschwinden).
 * Whitespace im Platzhalter wird toleriert: {{ key }}.
 */
export function renderTemplate(body: string, context: Record<string, string>): string {
  return body.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => {
    const val = context[key];
    return val === undefined || val === null ? match : String(val);
  });
}

/** Alle Platzhalter-Schlüssel aus einem Text extrahieren (dedupliziert). */
export function extractPlaceholders(body: string): string[] {
  const set = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)) set.add(m[1]);
  return [...set];
}

/** Platzhalter, die Vorlagen für Briefe und Serien-Mails anbieten (#130). */
export const TEMPLATE_PLACEHOLDERS = [
  "mieter.name",
  "mieter.anrede",
  "eigentuemer.name",
  "eigentuemer.anrede",
  "objekt.name",
  "einheit.bezeichnung",
  "vertrag.kaltmiete",
  "datum",
];

/**
 * Kontext für eine Person (#130): Name und Anrede immer, Objekt/Einheit/Kaltmiete aus dem
 * (aktuellen) Vertrag bzw. der Eigentumseinheit, wenn vorhanden. Fehlt etwas, bleibt der
 * Platzhalter sichtbar stehen.
 */
export function templateContext(c: {
  person: { firstName: string; lastName: string };
  /** Begrüßung nach Anrede und Begrüßungsform (#170); ohne: „Guten Tag Vorname Nachname“ */
  greeting?: string;
  date: Date;
  currency?: Currency;
  lease?: { rentCold?: number | null; unitLabel: string; propertyName: string } | null;
}): Record<string, string> {
  const name = `${c.person.firstName} ${c.person.lastName}`.trim();
  const ctx: Record<string, string> = {
    "mieter.name": name,
    "eigentuemer.name": name,
    "mieter.anrede": c.greeting ?? `Guten Tag ${name}`,
    "eigentuemer.anrede": c.greeting ?? `Guten Tag ${name}`,
    datum: c.date.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }),
  };
  if (c.lease) {
    ctx["objekt.name"] = c.lease.propertyName;
    ctx["einheit.bezeichnung"] = c.lease.unitLabel;
    if (c.lease.rentCold != null)
      ctx["vertrag.kaltmiete"] = money(c.lease.rentCold, "de", c.currency, true);
  }
  return ctx;
}
