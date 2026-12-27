import type { StatementItem } from "@/lib/allocation/statement";
import { noteAccountNumber } from "@/lib/cost-account";

// Zeilen der Einzelabrechnung (#94): je Kostenposition Gesamtkosten, Schlüssel, Verteilung
// (Anteil der Einheit am Verteilerkreis), Zeitanteil und Betrag. Rein, damit testbar;
// das PDF (server/statement-pdf.ts) setzt nur noch die Texte.

export type StatementRow = {
  label: string;
  total: number;
  key: string;
  basis: string;
  share: string;
  amount: number;
};

const num = (v: number, digits = 2) =>
  new Intl.NumberFormat("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

const KEY: Record<string, string> = {
  AREA: "Wohnfläche",
  UNITS: "Einheiten",
  PERSONS: "Personen",
  CONSUMPTION: "Verbrauch (Zähler)",
  MEA: "MEA", // kurz, sonst bricht die Schlüsselspalte im PDF um (#163)
  CUSTOM: "Festanteil",
};

type CostRef = {
  id: string; type: string; note: string | null; externalProvider?: string | null; externalDate?: Date | null;
  /** Leistungszeitraum nur teilweise im Abrechnungszeitraum: erfasster Betrag und Tage */
  fullAmount?: number; serviceShare?: { days: number; totalDays: number; text: string } | null;
};

/**
 * Bezeichnung einer Kostenposition, bei Leistungszeitraum mit dem anteiligen Teil. Notizen, die nur auf ein
 * Konto verweisen („Konto 4010 …“ aus einem Import), sind intern und erscheinen nicht in der Abrechnung.
 */
export function costTitle(c: CostRef, costLabel: (type: string) => string): string {
  const base = `${costLabel(c.type)}${c.note && noteAccountNumber(c.note) == null ? ` (${c.note})` : ""}`;
  const s = c.serviceShare;
  if (!s) return base;
  const full = c.fullAmount != null ? ` von ${num(c.fullAmount)} €` : "";
  return `${base}, anteilig ${s.text} (${s.days}/${s.totalDays} Tage${full})`;
}

function basisText(i: StatementItem): string {
  switch (i.method) {
    case "AREA":
      return `${num(i.unitBasis)} von ${num(i.totalBasis)} m²`;
    case "UNITS":
      return `${num(i.unitBasis, 0)} von ${num(i.totalBasis, 0)} Einheiten`;
    case "PERSONS":
      // mit Zeitscheiben: Personen × Anteil der Tage (#90)
      return i.apportion === "persons"
        ? `${num(i.unitBasis)} von ${num(i.totalBasis)} Personenjahren`
        : `${num(i.unitBasis, 0)} von ${num(i.totalBasis, 0)} Personen`;
    case "CONSUMPTION":
      return `${num(i.unitBasis)} von ${num(i.totalBasis)}`;
    case "MEA":
      return `${num(i.unitBasis)} von ${num(i.totalBasis)}`;
    case "CUSTOM":
      return `${num(i.unitBasis)} von ${num(i.totalBasis)}`;
    default:
      return "";
  }
}

/** Zeitanteil, leer wenn das Mietverhältnis die Position ganz trägt; bei Personen steckt er in den Personenjahren. */
function shareText(i: StatementItem, timeShare: string): string {
  if (i.apportion === "persons" || i.leaseFactor >= 1 - 1e-9) return "";
  if (i.apportion === "months") return timeShare;
  if (i.apportion === "reading") return `${num(i.leaseFactor * 100, 0)} % lt. Ablesung`;
  return `${num(i.leaseFactor * 100, 0)} %`;
}

export function statementRows(
  items: StatementItem[],
  costs: CostRef[],
  costLabel: (type: string) => string,
  /** Zeitanteil als Text, z. B. "7/12" oder "139/365 Tage" (#108) */
  timeShare: string,
): StatementRow[] {
  const byId = new Map(costs.map((c) => [c.id, c]));
  return items.map((i) => {
    const c = byId.get(i.costId);
    const name = c ? costTitle(c, costLabel) : i.costId;
    // Externe Abrechnung (#120): „lt. Abrechnung ista vom 12.03.2026“
    const ext = c?.externalProvider
      ? ` lt. Abrechnung ${c.externalProvider}${c.externalDate ? ` vom ${c.externalDate.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" })}` : ""}`
      : "";
    const part = i.part === "base" ? " – Grundkosten" : i.part === "consumption" ? " – Verbrauchskosten" : "";
    const key = i.method === "CUSTOM" && c?.externalProvider ? "Einzelabrechnung" : (KEY[i.method] ?? i.method);
    return {
      label: name + ext + part,
      total: i.total,
      key: i.fallback ? `${key} (keine Verbrauchswerte)` : key,
      basis: basisText(i),
      share: shareText(i, timeShare),
      amount: i.amount,
    };
  });
}
