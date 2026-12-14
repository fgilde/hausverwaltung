// Kontenplan (#202): eigene Konten als benannte Unterart einer Kostenart. Ohne eigenes Konto gilt das
// Standardkonto der Kostenart; Abrechnung und Anlage V rechnen weiter über die Kostenart.

export const COST_TYPES = [
  "GRUNDSTEUER", "WASSER", "ENTWAESSERUNG", "HEIZUNG", "WARMWASSER", "AUFZUG", "STRASSENREINIGUNG", "MUELL", "GEBAEUDEREINIGUNG",
  "GARTENPFLEGE", "BELEUCHTUNG", "SCHORNSTEIN", "VERSICHERUNG", "HAUSWART", "KABEL", "INSTANDHALTUNG", "VERWALTUNG", "SCHULDZINSEN", "SONSTIGE",
] as const;
export type CostTypeKey = (typeof COST_TYPES)[number];

export type CostAccountLike = { id: string; number: number | null; name: string; costType: string; active?: boolean; method?: string | null; umlagefaehig?: boolean | null };

/** Anzeige eines Kontos: „4080 Allgemeinstrom“ bzw. nur der Name. */
export const accountLabel = (a: { number: number | null; name: string }) => (a.number != null ? `${a.number} ${a.name}` : a.name);

/** Auswahlwert im Formular: eigenes Konto „acc:<id>“ oder Standardkonto der Kostenart „type:<TYP>“. */
export function accountChoice(cost: { accountId?: string | null; type: string }) {
  return cost.accountId ? `acc:${cost.accountId}` : `type:${cost.type}`;
}

export function parseAccountChoice(v: string): { accountId: string } | { type: CostTypeKey } | null {
  if (v.startsWith("acc:") && v.length > 4) return { accountId: v.slice(4) };
  if (v.startsWith("type:") && (COST_TYPES as readonly string[]).includes(v.slice(5))) return { type: v.slice(5) as CostTypeKey };
  return null;
}

/** Optionen: Standardkonten der Kostenarten, danach die eigenen aktiven Konten nach Nummer bzw. Name. */
export function accountOptions(accounts: CostAccountLike[], typeLabel: (t: string) => string, keep?: string | null) {
  const own = accounts
    .filter((a) => a.active !== false || a.id === keep)
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.name.localeCompare(b.name))
    .map((a) => ({ value: `acc:${a.id}`, label: `${accountLabel(a)} (${typeLabel(a.costType)})` }));
  return [...own, ...COST_TYPES.map((t) => ({ value: `type:${t}`, label: typeLabel(t) }))];
}

/**
 * Kontenplan-CSV (Semikolon, Kopfzeile nummer;bezeichnung;kostenart). Kostenart als Schlüssel (BELEUCHTUNG)
 * oder Bezeichnung laut `typeLabel` (Beleuchtung). Liefert Konten oder den ersten Fehler mit Zeilennummer.
 */
export type ParsedAccount = { number: number | null; name: string; costType: CostTypeKey; umlagefaehig?: boolean | null; method?: DefaultMethod | null };

export function parseAccountsCsv(text: string, typeLabel: (t: string) => string, methodLabel: (m: string) => string = (m) => m): { accounts: ParsedAccount[] } | { error: string } {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).map((l, i) => ({ l, no: i + 1 })).filter((x) => x.l.replace(/;/g, "").trim());
  if (!lines.length) return { error: "Datei ist leer" };
  const head = lines[0].l.split(";").map((h) => h.trim().toLowerCase());
  const need = ["nummer", "bezeichnung", "kostenart"];
  const missing = need.filter((h) => !head.includes(h));
  if (missing.length) return { error: `Spalten fehlen: ${missing.join(", ")}` };
  const byLabel = new Map(COST_TYPES.map((t) => [typeLabel(t).toLowerCase(), t]));
  const out: ParsedAccount[] = [];
  const hasUml = head.includes("umlagefaehig"), hasKey = head.includes("schluessel");
  for (const { l, no } of lines.slice(1)) {
    const c = l.split(";").map((x) => x.trim());
    const col = (h: string) => c[head.indexOf(h)] ?? "";
    const numRaw = col("nummer");
    const number = numRaw ? Number(numRaw) : null;
    const name = col("bezeichnung");
    const kind = col("kostenart");
    const costType = (COST_TYPES as readonly string[]).includes(kind.toUpperCase()) ? (kind.toUpperCase() as CostTypeKey) : byLabel.get(kind.toLowerCase());
    if (number != null && !Number.isInteger(number)) return { error: `Zeile ${no}: Nummer muss eine ganze Zahl sein` };
    if (!name) return { error: `Zeile ${no}: Bezeichnung fehlt` };
    if (!costType) return { error: `Zeile ${no}: unbekannte Kostenart „${kind}“` };
    if (number != null && out.some((a) => a.number === number)) return { error: `Zeile ${no}: Nummer ${number} doppelt` };
    const a: ParsedAccount = { number, name, costType };
    if (hasUml) {
      const u = parseYesNo(col("umlagefaehig"));
      if (u === undefined) return { error: `Zeile ${no}: umlagefaehig „${col("umlagefaehig")}“ (ja/nein erwartet)` };
      a.umlagefaehig = u;
    }
    if (hasKey) {
      const m = parseMethod(col("schluessel"), methodLabel);
      if (m === undefined) return { error: `Zeile ${no}: unbekannter Schlüssel „${col("schluessel")}“` };
      a.method = m;
    }
    out.push(a);
  }
  return out.length ? { accounts: out } : { error: "Keine Konten in der Datei" };
}

/** Verteilerschlüssel, die ein Konto vorgeben kann (#206); Festanteile brauchen Werte je Einheit und bleiben außen vor. */
export const DEFAULT_METHODS = ["AREA", "UNITS", "PERSONS", "CONSUMPTION", "MEA"] as const;
export type DefaultMethod = (typeof DEFAULT_METHODS)[number];
const METHOD_WORDS: Record<string, DefaultMethod> = { "fläche": "AREA", "flaeche": "AREA", "einheiten": "UNITS", "personen": "PERSONS", "verbrauch": "CONSUMPTION" };

/** ja/nein → boolean, leer → null, sonst undefined (ungültig). */
function parseYesNo(v: string): boolean | null | undefined {
  const x = v.trim().toLowerCase();
  if (!x) return null;
  if (["ja", "j", "yes", "true", "1", "x"].includes(x)) return true;
  if (["nein", "n", "no", "false", "0"].includes(x)) return false;
  return undefined;
}

/** Schlüssel als Kürzel (AREA), Bezeichnung (Wohnfläche) oder Kurzwort (Fläche); leer → null, sonst undefined. */
function parseMethod(v: string, label: (m: string) => string): DefaultMethod | null | undefined {
  const x = v.trim();
  if (!x) return null;
  if ((DEFAULT_METHODS as readonly string[]).includes(x.toUpperCase())) return x.toUpperCase() as DefaultMethod;
  const l = x.toLowerCase();
  return DEFAULT_METHODS.find((m) => label(m).toLowerCase() === l) ?? METHOD_WORDS[l];
}

/** Vorgaben je Auswahlwert („acc:<id>“) für Kostendialog und Regeln (#206). */
export function accountDefaults(accounts: { id: string; method?: string | null; umlagefaehig?: boolean | null }[]) {
  return Object.fromEntries(
    accounts
      .filter((a) => a.method != null || a.umlagefaehig != null)
      .map((a) => [`acc:${a.id}`, { method: a.method ?? null, umlagefaehig: a.umlagefaehig == null ? null : String(a.umlagefaehig) }]),
  );
}

/** Kontonummer aus einer Import-Notiz „Konto 4080 Allgemeinstrom; …“ (#203), sonst null. */
export function noteAccountNumber(note: string | null | undefined): number | null {
  const m = /^Konto (\d+)\s/.exec(note ?? "");
  return m ? Number(m[1]) : null;
}

type NoteCost = { id: string; note: string | null; type: string; amount: number };

/** Positionen ohne Konto, deren Notiz auf die Kontonummer verweist (#203); abweichende Kostenart getrennt. */
export function noteMatches(account: { number: number | null; costType: string }, costs: NoteCost[]) {
  const hits = account.number == null ? [] : costs.filter((c) => noteAccountNumber(c.note) === account.number);
  const match = hits.filter((c) => c.type === account.costType);
  const conflict = hits.filter((c) => c.type !== account.costType);
  const sum = (xs: NoteCost[]) => Math.round(xs.reduce((a, c) => a + c.amount, 0) * 100) / 100;
  return { match: match.map((c) => c.id), matchSum: sum(match), conflict: conflict.map((c) => c.id), conflictSum: sum(conflict) };
}
