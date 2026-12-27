import type { StatementItem } from "@/lib/allocation/statement";
import { noteAccountNumber } from "@/lib/cost-account";
import type { Currency } from "@/lib/currency";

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
  HEATING_AREA: "Heizfläche",
  ROOMS: "Zimmer",
  KEY: "Schlüssel",
};

/** eigene Umlageschlüssel des Objekts je keyId */
export type KeyNames = Record<string, { name: string; unitLabel: string | null }>;

type KeyedCost = { method: string; keyId?: string | null; method2?: string | null; key2Id?: string | null; share1Pct?: number | null };

/** Bezeichnung eines Schlüssels; `label` übersetzt die Standardschlüssel. */
export function keyName(method: string, keyId: string | null | undefined, keys: KeyNames | undefined, label: (m: string) => string = (m) => KEY[m] ?? m): string {
  if (method === "KEY") return (keyId && keys?.[keyId]?.name) || label(method);
  return label(method);
}

/** Schlüssel einer Kostenposition als Text, bei zwei Schlüsseln „50 % Wohnfläche / 50 % Personen“. */
export function costKeyText(c: KeyedCost, keys: KeyNames | undefined, label?: (m: string) => string): string {
  const first = keyName(c.method, c.keyId, keys, label);
  if (!c.method2) return first;
  const p = c.share1Pct ?? 50;
  return `${p} % ${first} / ${100 - p} % ${keyName(c.method2, c.key2Id, keys, label)}`;
}

type CostRef = {
  id: string; type: string; note: string | null; externalProvider?: string | null; externalDate?: Date | null;
  /** Leistungszeitraum nur teilweise im Abrechnungszeitraum: erfasster Betrag und Tage */
  fullAmount?: number; serviceShare?: { days: number; totalDays: number; text: string } | null;
};

/**
 * Bezeichnung einer Kostenposition, bei Leistungszeitraum mit dem anteiligen Teil. Notizen, die nur auf ein
 * Konto verweisen („Konto 4010 …“ aus einem Import), sind intern und erscheinen nicht in der Abrechnung.
 */
export function costTitle(c: CostRef, costLabel: (type: string) => string, currency: Currency = "EUR"): string {
  const base = `${costLabel(c.type)}${c.note && noteAccountNumber(c.note) == null ? ` (${c.note})` : ""}`;
  const s = c.serviceShare;
  if (!s) return base;
  const full = c.fullAmount != null ? ` von ${num(c.fullAmount)} ${currency === "EUR" ? "€" : currency}` : "";
  return `${base}, anteilig ${s.text} (${s.days}/${s.totalDays} Tage${full})`;
}

function basisText(i: StatementItem, keys?: KeyNames): string {
  switch (i.method) {
    case "AREA":
    case "HEATING_AREA":
      return `${num(i.unitBasis)} von ${num(i.totalBasis)} m²`;
    case "ROOMS":
      return `${num(i.unitBasis, 1)} von ${num(i.totalBasis, 1)} Zimmern`;
    case "KEY": {
      const u = i.keyId ? keys?.[i.keyId]?.unitLabel : null;
      return `${num(i.unitBasis)} von ${num(i.totalBasis)}${u ? ` ${u}` : ""}`;
    }
    case "UNITS":
      return `${num(i.unitBasis, 0)} von ${num(i.totalBasis, 0)} Einheiten`;
    case "PERSONS":
      // mit Zeitscheiben: Personen × Monate (#90, #287); gespeichert sind Personenjahre
      return i.apportion === "persons"
        ? `${num(i.unitBasis * 12)} von ${num(i.totalBasis * 12)} Personenmonaten`
        : `${num(i.unitBasis, 1)} von ${num(i.totalBasis, 1)} Personen`;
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

/** Zeitanteil, leer wenn das Mietverhältnis die Position ganz trägt; bei Personen steckt er in den Personenmonaten. */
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
  keys?: KeyNames,
  currency: Currency = "EUR",
): StatementRow[] {
  const byId = new Map(costs.map((c) => [c.id, c]));
  // Stellplatz ohne Personen: keine Zeile „0 von …“ (#281)
  return items.filter((i) => i.method !== "PERSONS" || i.unitBasis || i.amount).map((i) => {
    const c = byId.get(i.costId);
    const name = c ? costTitle(c, costLabel, currency) : i.costId;
    // Externe Abrechnung (#120): „lt. Abrechnung ista vom 12.03.2026“
    const ext = c?.externalProvider
      ? ` lt. Abrechnung ${c.externalProvider}${c.externalDate ? ` vom ${c.externalDate.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" })}` : ""}`
      : "";
    const part = i.part === "base" ? " – Grundkosten" : i.part === "consumption" ? " – Verbrauchskosten" : "";
    const key = i.method === "CUSTOM" && c?.externalProvider ? "Einzelabrechnung" : keyName(i.method, i.keyId, keys);
    return {
      label: name + ext + part,
      total: i.total,
      key: i.fallback ? `${key} (keine Verbrauchswerte)` : key,
      basis: basisText(i, keys),
      share: shareText(i, timeShare),
      amount: i.amount,
    };
  });
}

export type S35aRow = { label: string; kind: "DIENSTLEISTUNG" | "HANDWERKER"; total: number; share: number };

/**
 * § 35a EStG: Arbeitskosten je Position und der Anteil dieses Mietverhältnisses
 * (Anteil an der Position × Arbeitskosten / Betrag der Position).
 */
export function s35aRows(
  items: StatementItem[],
  costs: (CostRef & { amount: number; s35aKind?: "DIENSTLEISTUNG" | "HANDWERKER" | null; s35aAmount?: number | null })[],
  costLabel: (type: string) => string,
  currency: Currency = "EUR",
  /** Minderungsquote 0..1: gemindert gezahlte Kosten sind auch nur gemindert begünstigt */
  reduction = 0,
): S35aRow[] {
  const out: S35aRow[] = [];
  for (const c of costs) {
    if (!c.s35aKind || !c.s35aAmount || !c.amount) continue;
    const mine = items.filter((i) => i.costId === c.id).reduce((a, i) => a + i.amount, 0);
    if (!mine) continue;
    // nach einer Gutschrift können die erfassten Arbeitskosten über dem Betrag liegen
    const labour = c.amount > 0 ? Math.min(c.s35aAmount, c.amount) : c.s35aAmount;
    out.push({ label: costTitle(c, costLabel, currency), kind: c.s35aKind, total: labour, share: Math.round(mine * (labour / c.amount) * (1 - reduction) * 100) / 100 });
  }
  return out;
}
