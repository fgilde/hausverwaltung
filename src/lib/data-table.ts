// Sortieren und Filtern von Tabellenzeilen (#Tabellen): reine Logik, genutzt von components/data-table.tsx.
// Der Zustand steht in der URL: ?sort=spalte:desc&q=suchtext&f.status=active (mit Präfix je Tabelle, wenn
// mehrere Tabellen auf einer Seite stehen: ?leases.sort=…).

export type SortValue = string | number | boolean | Date | null | undefined;
export type SortDir = "asc" | "desc";
export interface SortState {
  col: string;
  dir: SortDir;
}

/** "start:desc" → { col: "start", dir: "desc" }; ohne Richtung aufsteigend; leer/ungültig → null. */
export function parseSort(v: string | null | undefined): SortState | null {
  if (!v) return null;
  const [col, dir] = v.split(":");
  if (!col) return null;
  return { col, dir: dir === "desc" ? "desc" : "asc" };
}

export function formatSort(s: SortState | null): string | null {
  return s ? `${s.col}:${s.dir}` : null;
}

/**
 * Klick auf einen Spaltenkopf. Eine neue Spalte beginnt mit ihrer ersten Richtung (`firstDir`: Datum und Beträge
 * sinnvollerweise absteigend, Text aufsteigend), der zweite Klick dreht um, der dritte schaltet zurück auf die
 * Standardsortierung der Tabelle (null).
 */
export function nextSort(current: SortState | null, col: string, firstDir: SortDir = "asc"): SortState | null {
  if (!current || current.col !== col) return { col, dir: firstDir };
  if (current.dir === firstDir) return { col, dir: firstDir === "asc" ? "desc" : "asc" };
  return null;
}

export const sameSort = (a: SortState | null, b: SortState | null) =>
  a === b || (!!a && !!b && a.col === b.col && a.dir === b.dir);

const collator = new Intl.Collator("de", { numeric: true, sensitivity: "base" });

const isEmpty = (v: SortValue) => v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));
const num = (v: SortValue) => (v instanceof Date ? v.getTime() : typeof v === "boolean" ? Number(v) : (v as number));

/**
 * Vergleich zweier Sortierwerte (aufsteigend). Leere Werte stehen immer am Ende, auch bei absteigender Sortierung,
 * deshalb liefert die Funktion die Richtung mit.
 */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDir = "asc"): number {
  const ea = isEmpty(a);
  const eb = isEmpty(b);
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const sign = dir === "desc" ? -1 : 1;
  if (typeof a === "string" || typeof b === "string") return sign * collator.compare(String(a), String(b));
  const d = num(a) - num(b);
  return sign * (d < 0 ? -1 : d > 0 ? 1 : 0);
}

/** Suchtext normalisieren: Kleinschreibung, Umlaute bleiben, Akzente und Mehrfach-Leerzeichen weg. */
export function normalizeSearch(s: string): string {
  return s
    .toLocaleLowerCase("de")
    .normalize("NFKD")
    .replace(/[\u0300-\u0307\u0309-\u036f]/g, "") // Akzente entfernen, Trema (U+0308) behalten: ä ≠ a
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (s: string) => normalizeSearch(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Jedes Wort der Suche muss am Anfang eines Wortes der Zeile stehen (in beliebiger Reihenfolge):
 * „EG“ findet „EG links“, aber nicht „Musterstraße“; „2. OG“ findet „2. OG rechts“.
 */
export function matchesSearch(text: string, q: string): boolean {
  const terms = words(q);
  if (terms.length === 0) return true;
  const hay = words(text);
  return terms.every((term) => hay.some((w) => w.startsWith(term)));
}

export interface TableRowData {
  sort?: Record<string, SortValue>;
  search?: string;
  filter?: Record<string, string | string[] | null | undefined>;
}

export interface TableQuery {
  sort: SortState | null;
  q: string;
  /** Spalte → gewählter Wert; leer = alle */
  filters: Record<string, string>;
}

/**
 * Indizes der sichtbaren Zeilen in Anzeigereihenfolge. Ohne Sortierung bleibt die Reihenfolge des Servers;
 * die Sortierung ist stabil (gleiche Werte behalten ihre Reihenfolge).
 */
export function applyTableQuery(rows: TableRowData[], query: TableQuery): number[] {
  const active = Object.entries(query.filters).filter(([, v]) => v);
  const idx: number[] = [];
  rows.forEach((r, i) => {
    if (query.q && !matchesSearch(r.search ?? "", query.q)) return;
    for (const [col, want] of active) {
      const have = r.filter?.[col];
      const ok = Array.isArray(have) ? have.includes(want) : have === want;
      if (!ok) return;
    }
    idx.push(i);
  });
  const s = query.sort;
  if (s) idx.sort((a, b) => compareSortValues(rows[a].sort?.[s.col], rows[b].sort?.[s.col], s.dir) || a - b);
  return idx;
}

/** URL-Wert für „alle“ bei Filtern mit Standardwert (ohne Parameter gilt der Standard). */
export const FILTER_ALL = "*";

/** Wirksame Filter: fehlender Parameter → Standardwert der Spalte, FILTER_ALL → alle. */
export function withFilterDefaults(filters: Record<string, string>, defaults: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...filters };
  for (const [col, def] of Object.entries(defaults)) if (out[col] === undefined) out[col] = def;
  for (const col of Object.keys(out)) if (out[col] === FILTER_ALL) out[col] = "";
  return out;
}

/** URL-Wert für eine Auswahl: Standard → kein Parameter, „alle“ bei Spalten mit Standard → FILTER_ALL. */
export function filterParam(value: string, def?: string): string {
  if (def && value === def) return "";
  if (def && !value) return FILTER_ALL;
  return value;
}

/** Name eines URL-Parameters mit optionalem Tabellenpräfix. */
export function paramName(prefix: string | undefined, name: string): string {
  return prefix ? `${prefix}.${name}` : name;
}

/** Zustand aus URL-Parametern lesen. */
export function readTableQuery(params: URLSearchParams, prefix?: string): TableQuery {
  const filters: Record<string, string> = {};
  const fp = paramName(prefix, "f.");
  params.forEach((v, k) => {
    if (k.startsWith(fp) && v) filters[k.slice(fp.length)] = v;
  });
  return { sort: parseSort(params.get(paramName(prefix, "sort"))), q: params.get(paramName(prefix, "q")) ?? "", filters };
}

/** Zustand in URL-Parameter schreiben; andere Parameter (propertyId, page …) bleiben erhalten. */
export function writeTableQuery(params: URLSearchParams, query: Partial<TableQuery>, prefix?: string): URLSearchParams {
  const out = new URLSearchParams(params);
  const set = (k: string, v: string | null) => (v ? out.set(k, v) : out.delete(k));
  if ("sort" in query) set(paramName(prefix, "sort"), formatSort(query.sort ?? null));
  if ("q" in query) set(paramName(prefix, "q"), query.q?.trim() ? query.q : null);
  if (query.filters) for (const [col, v] of Object.entries(query.filters)) set(paramName(prefix, `f.${col}`), v || null);
  return out;
}

/**
 * Rang einer Etage aus der Einheitenbezeichnung, damit Einheiten in Hausreihenfolge sortieren
 * (Keller, EG, 1. OG, 2. OG …, DG) statt alphabetisch („1. OG“ < „EG“). Unbekannt → null.
 */
export function floorRank(label: string): number | null {
  const l = label.toLocaleLowerCase("de");
  if (/\b(kg|ug|keller|souterrain|tiefgarage|tg)\b/.test(l)) return -1;
  if (/\b(eg|erdgeschoss|hochparterre|hp)\b/.test(l)) return 0;
  const og = l.match(/(\d+)\s*\.?\s*(og|obergeschoss|etage|stock)/);
  if (og) return Number(og[1]);
  if (/\b(dg|dachgeschoss|ds|spitzboden)\b/.test(l)) return 90;
  return null;
}

/** Sortierwert für Einheiten: Objekt, dann Etage, dann Bezeichnung (natürlich sortiert). */
export function unitSortKey(property: string, label: string): string {
  const r = floorRank(label);
  const rank = r === null ? "zz" : String(r + 10).padStart(3, "0");
  return [property, rank, label].join(" | ");
}

const FLOOR_TOKEN = /\b(?:kg|ug|keller|souterrain|tiefgarage|tg|eg|erdgeschoss|hochparterre|hp|dg|dachgeschoss|ds|spitzboden)\b|\d+\s*\.?\s*(?:og|obergeschoss|etage|stock)\b/i;

/** Beschriftungen vergleichen: alphabetisch, Zahlen natürlich, Etagen in Hausreihenfolge (Keller, EG, 1. OG …, DG). */
export function compareLabels(a: string, b: string): number {
  const key = (s: string) => s.replace(FLOOR_TOKEN, (m) => `#${String((floorRank(m) ?? 0) + 10).padStart(3, "0")}`);
  return collator.compare(key(a), key(b)) || collator.compare(a, b);
}

/** Auswahl-Optionen alphabetisch; Leer-Optionen („keine“, „alle“) bleiben vorn. */
export function sortOptions<T extends { value: string; label: string }>(options: T[]): T[] {
  const empty = options.filter((o) => o.value === "");
  return [...empty, ...options.filter((o) => o.value !== "").sort((x, y) => compareLabels(x.label, y.label))];
}

/** Sichtbare Zeilen als CSV (Semikolon, für Excel mit deutscher Einstellung). */
export function toCsv(header: string[], rows: string[][]): string {
  const cell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
}
