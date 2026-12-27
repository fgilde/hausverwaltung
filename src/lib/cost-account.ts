// Kontenplan (#202): eigene Konten als benannte Unterart einer Kostenart. Ohne eigenes Konto gilt das
// Standardkonto der Kostenart; Abrechnung und Anlage V rechnen weiter über die Kostenart.

export const COST_TYPES = [
  "GRUNDSTEUER", "WASSER", "ENTWAESSERUNG", "HEIZUNG", "WARMWASSER", "AUFZUG", "STRASSENREINIGUNG", "MUELL", "GEBAEUDEREINIGUNG",
  "GARTENPFLEGE", "BELEUCHTUNG", "SCHORNSTEIN", "VERSICHERUNG", "HAUSWART", "KABEL", "INSTANDHALTUNG", "VERWALTUNG", "SCHULDZINSEN", "SONSTIGE",
  // neue Arten nur hinten anfügen: die Reihenfolge bestimmt DEFAULT_TYPE_NUMBER
  "ALLGEMEINSTROM", "WINTERDIENST",
] as const;
export type CostTypeKey = (typeof COST_TYPES)[number];

export type CostAccountLike = {
  id: string; number: number | null; name: string; costType: string; active?: boolean; method?: string | null; umlagefaehig?: boolean | null;
  method2?: string | null; share1Pct?: number | null; s35aKind?: string | null; s35aPct?: number | null;
};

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

/** Vorbelegte vierstellige Nummern der Standardkonten (Kostenarten): 4010, 4020, … in der Reihenfolge von COST_TYPES. */
export const DEFAULT_TYPE_NUMBER = Object.fromEntries(COST_TYPES.map((t, i) => [t, 4010 + i * 10])) as Record<CostTypeKey, number>;
/** Umlagefähig ohne eigene Vorgabe: alles außer Instandhaltung, Verwaltung und Schuldzinsen. */
export const typeUmlageDefault = (t: string) => !["INSTANDHALTUNG", "VERWALTUNG", "SCHULDZINSEN"].includes(t);
/** Kontonummern sind vierstellig. */
export const isAccountNumber = (n: number) => Number.isInteger(n) && n >= 1000 && n <= 9999;

/** Standardschlüssel je Kostenart (wie WISO): Verbrauchsnahes nach Personen, Heizung nach Verbrauch, sonst Fläche. */
export const TYPE_METHOD_DEFAULT: Record<CostTypeKey, string> = {
  GRUNDSTEUER: "AREA", WASSER: "PERSONS", ENTWAESSERUNG: "PERSONS", HEIZUNG: "CONSUMPTION", WARMWASSER: "CONSUMPTION", AUFZUG: "UNITS",
  STRASSENREINIGUNG: "AREA", MUELL: "PERSONS", GEBAEUDEREINIGUNG: "AREA", GARTENPFLEGE: "AREA", BELEUCHTUNG: "AREA", SCHORNSTEIN: "AREA",
  VERSICHERUNG: "AREA", HAUSWART: "AREA", KABEL: "UNITS", INSTANDHALTUNG: "AREA", VERWALTUNG: "UNITS", SCHULDZINSEN: "AREA", SONSTIGE: "AREA",
  ALLGEMEINSTROM: "AREA", WINTERDIENST: "AREA",
};
/** § 35a EStG je Kostenart ohne eigene Vorgabe */
export const TYPE_S35A_DEFAULT: Partial<Record<CostTypeKey, "DIENSTLEISTUNG" | "HANDWERKER">> = {
  GEBAEUDEREINIGUNG: "DIENSTLEISTUNG", GARTENPFLEGE: "DIENSTLEISTUNG", HAUSWART: "DIENSTLEISTUNG", SCHORNSTEIN: "HANDWERKER",
  WINTERDIENST: "DIENSTLEISTUNG",
};

export type TypeSetting = {
  type: CostTypeKey; number: number | null; umlagefaehig: boolean; method: string; method2: string | null; share1Pct: number | null;
  s35aKind: string | null; s35aPct: number | null; custom: boolean;
};

type SettingRow = {
  type: string; number: number | null; umlagefaehig: boolean | null; method: string | null;
  method2?: string | null; share1Pct?: number | null; s35aKind?: string | null; s35aPct?: number | null;
};

/**
 * Wirksame Vorgaben je Kostenart: gespeicherte Einstellung, sonst Standard. Die vorbelegte Nummer entfällt,
 * wenn ein eigenes Konto oder eine andere Kostenart sie schon trägt.
 */
export function effectiveTypes(settings: SettingRow[], accounts: { number: number | null }[]): TypeSetting[] {
  const byType = new Map(settings.map((x) => [x.type, x]));
  const taken = new Set<number>([...accounts.map((a) => a.number), ...settings.map((x) => x.number)].filter((n): n is number => n != null));
  return COST_TYPES.map((t) => {
    const x = byType.get(t);
    const def = DEFAULT_TYPE_NUMBER[t];
    return {
      type: t,
      number: x?.number ?? (taken.has(def) ? null : def),
      umlagefaehig: x?.umlagefaehig ?? typeUmlageDefault(t),
      method: x?.method ?? TYPE_METHOD_DEFAULT[t],
      method2: x?.method2 ?? null,
      share1Pct: x?.share1Pct ?? null,
      // § 35a: gespeichert gilt auch „keine“ (Kind null bei gespeicherter Einstellung mit s35aPct 0)
      s35aKind: x && (x.s35aKind != null || x.s35aPct === 0) ? (x.s35aKind ?? null) : (TYPE_S35A_DEFAULT[t] ?? null),
      s35aPct: x?.s35aPct ?? null,
      custom: !!x,
    };
  });
}

/** „4210 Gebäudereinigung“ bzw. nur der Name ohne Nummer. */
export const numbered = (number: number | null | undefined, name: string) => (number != null ? `${number} ${name}` : name);

/** Bezeichnung einer Kostenart mit Nummer laut Kontenplan. */
export function typeLabelWith(types: TypeSetting[] | undefined, typeLabel: (t: string) => string) {
  const nums = new Map((types ?? []).map((x) => [x.type as string, x.number]));
  return (t: string) => numbered(nums.get(t), typeLabel(t));
}

/** Optionen: eigene und Standardkonten zusammen nach Nummer (ohne Nummer zuletzt), dann nach Name; `byName` alphabetisch mit dem Namen vorn (#280). */
export function accountOptions(accounts: CostAccountLike[], typeLabel: (t: string) => string, keep?: string | null, types?: TypeSetting[], byName = false) {
  const nums = new Map((types ?? []).map((x) => [x.type as string, x.number]));
  const rows = [
    ...accounts
      .filter((a) => a.active !== false || a.id === keep)
      .map((a) => ({ n: a.number, name: a.name, value: `acc:${a.id}`, label: `${accountLabel(a)} (${typeLabel(a.costType)})` })),
    ...COST_TYPES.map((t) => {
      const n = nums.get(t) ?? null;
      return { n, name: typeLabel(t), value: `type:${t}`, label: numbered(n, typeLabel(t)) };
    }),
  ];
  return rows
    .sort((a, b) => (byName ? 0 : (a.n ?? Infinity) - (b.n ?? Infinity)) || a.name.localeCompare(b.name))
    .map(({ n, name, value, label }) => ({ value, label: byName && n != null ? `${name} (${n})` : label }));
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
export const DEFAULT_METHODS = ["AREA", "HEATING_AREA", "ROOMS", "UNITS", "PERSONS", "CONSUMPTION", "MEA"] as const;
export type DefaultMethod = (typeof DEFAULT_METHODS)[number];
const METHOD_WORDS: Record<string, DefaultMethod> = {
  "fläche": "AREA", "flaeche": "AREA", "einheiten": "UNITS", "personen": "PERSONS", "verbrauch": "CONSUMPTION", "heizfläche": "HEATING_AREA", "zimmer": "ROOMS",
};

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

/** Schlüssel im Formular: Standardschlüssel („AREA“) oder eigener Schlüssel des Objekts („KEY:<id>“). */
export const encodeKey = (method: string | null | undefined, keyId?: string | null) => (method === "KEY" && keyId ? `KEY:${keyId}` : (method ?? ""));
export function parseKey(v: string): { method: string; keyId: string | null } | null {
  if (!v) return null;
  if (v.startsWith("KEY:") && v.length > 4) return { method: "KEY", keyId: v.slice(4) };
  return v === "KEY" ? null : { method: v, keyId: null };
}

/** Vorgabe als Formularwerte (method/keyId getrennt), z. B. für die erste Kontenauswahl. */
export function defaultValues(d: KeyDefault | undefined) {
  if (!d) return undefined;
  const a = parseKey(d.method ?? ""), b = parseKey(d.method2 ?? "");
  return {
    method: a?.method ?? null, keyId: a?.keyId ?? null, method2: b?.method ?? null, key2Id: b?.keyId ?? null,
    share1Pct: d.share1Pct ? Number(d.share1Pct) : null, s35aKind: d.s35aKind || null, s35aPct: d.s35aPct ? Number(d.s35aPct) : null,
  };
}

/** Vorgabe eines Kontos: Schlüssel (kodiert), zweiter Schlüssel mit Anteil, Umlagefähigkeit, § 35a. */
export type KeyDefault = {
  method: string | null; method2: string | null; share1Pct: string | null; umlagefaehig: string | null; s35aKind: string | null; s35aPct: string | null;
};
export type PropertyOverride = { choice: string; method: string; keyId: string | null; method2: string | null; key2Id: string | null; share1Pct: number | null };

const str = (v: number | boolean | null | undefined) => (v == null ? null : String(v));

/**
 * Vorgaben je Auswahlwert („acc:<id>“, „type:<TYP>“) für Kostendialog, Assistent und Regeln (#206).
 * Ein eigenes Konto ohne Schlüssel erbt den der Kostenart; ein Objekt kann den Schlüssel übersteuern.
 */
export function accountDefaults(accounts: CostAccountLike[], types?: TypeSetting[], overrides?: PropertyOverride[]): Record<string, KeyDefault> {
  const byType = new Map((types ?? []).map((x) => [x.type as string, x]));
  const out: Record<string, KeyDefault> = {};
  for (const x of types ?? []) {
    out[`type:${x.type}`] = {
      method: x.method, method2: x.method2, share1Pct: str(x.share1Pct), umlagefaehig: String(x.umlagefaehig), s35aKind: x.s35aKind ?? "", s35aPct: str(x.s35aPct),
    };
  }
  for (const a of accounts) {
    const t = byType.get(a.costType);
    const own = a.method != null;
    out[`acc:${a.id}`] = {
      method: a.method ?? t?.method ?? null,
      method2: own ? (a.method2 ?? null) : (t?.method2 ?? null),
      share1Pct: own ? str(a.share1Pct) : str(t?.share1Pct),
      umlagefaehig: a.umlagefaehig != null ? String(a.umlagefaehig) : t ? String(t.umlagefaehig) : null,
      s35aKind: a.s35aKind != null || a.s35aPct === 0 ? (a.s35aKind ?? "") : (t?.s35aKind ?? ""),
      s35aPct: a.s35aKind != null ? str(a.s35aPct) : str(t?.s35aPct),
    };
  }
  for (const o of overrides ?? []) {
    const d = out[o.choice];
    if (!d) continue;
    out[o.choice] = { ...d, method: encodeKey(o.method, o.keyId), method2: o.method2 ? encodeKey(o.method2, o.key2Id) : null, share1Pct: str(o.share1Pct) };
  }
  return out;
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
