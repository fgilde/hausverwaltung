// Ein-/ausgeblendete Tabellenspalten je Benutzer (User.tableColumns). Gespeichert sind nur Abweichungen vom
// Standard: { "units": { "rooms": true, "type": false } }. Neue Spalten erscheinen so weiter wie vorgesehen.

export type ColumnPrefs = Record<string, boolean>;
export type TableColumns = Record<string, ColumnPrefs>;

const KEY = /^[A-Za-z0-9_.:-]{1,80}$/;
const MAX_TABLES = 200;
const MAX_COLUMNS = 200;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const isTableName = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

/** Nur gültige Spaltennamen mit Ja/Nein übernehmen. */
export function cleanPrefs(raw: unknown): ColumnPrefs {
  if (!isObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter((e): e is [string, boolean] => KEY.test(e[0]) && typeof e[1] === "boolean")
      .slice(0, MAX_COLUMNS),
  );
}

export function readTableColumns(raw: unknown): TableColumns {
  if (!isObject(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k]) => KEY.test(k)).slice(0, MAX_TABLES).map(([k, v]) => [k, cleanPrefs(v)]));
}

/** Auswahl einer Tabelle ersetzen; ohne Abweichung vom Standard entfällt der Eintrag. */
export function withTablePrefs(all: TableColumns, table: string, prefs: ColumnPrefs): TableColumns {
  const next = { ...all };
  delete next[table];
  return Object.keys(prefs).length ? { ...next, [table]: prefs } : next;
}

/** Spalte sichtbar? `off` sind die Spalten, die ohne eigene Auswahl ausgeblendet sind. */
export function columnVisible(prefs: ColumnPrefs, off: readonly string[], col: string): boolean {
  return prefs[col] ?? !off.includes(col);
}

/** Spalte ein- oder ausblenden; entspricht das dem Standard, wird nichts gespeichert. */
export function setColumn(prefs: ColumnPrefs, off: readonly string[], col: string, on: boolean): ColumnPrefs {
  const next = { ...prefs };
  delete next[col];
  return on === !off.includes(col) ? next : { ...next, [col]: on };
}
