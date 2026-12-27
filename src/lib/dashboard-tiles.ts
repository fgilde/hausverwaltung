// Dashboard-Kacheln: Kennzahlen und Bereiche, je Benutzer wählbar und sortierbar (User.dashboardTiles).

export const STAT_TILES = [
  "properties",
  "units",
  "occupied",
  "vacant",
  "monthlyRent",
  "openItemsValue",
  "bookedTx",
  "toReview",
  "openTickets",
  "dueMaintenance",
  "contractsNotice",
] as const;
export const SECTION_TILES = ["charts", "tasks", "assistant", "propertyList"] as const;
export const ALL_TILES = [...STAT_TILES, ...SECTION_TILES] as const;
export type TileKey = (typeof ALL_TILES)[number];

export const DEFAULT_TILES: TileKey[] = [
  "properties",
  "units",
  "occupied",
  "vacant",
  "monthlyRent",
  "openItemsValue",
  "bookedTx",
  "toReview",
  "openTickets",
  "dueMaintenance",
  "charts",
  "tasks",
  "assistant",
  "propertyList",
];

export const isStatTile = (k: TileKey) => (STAT_TILES as readonly string[]).includes(k);

/** Gespeicherte Auswahl lesen: unbekannte Schlüssel und Doppelte verwerfen; null/ungültig = Standard. */
export function normalizeTiles(v: unknown): TileKey[] {
  if (!Array.isArray(v)) return DEFAULT_TILES;
  const seen = new Set<string>();
  const out: TileKey[] = [];
  for (const k of v) {
    if (typeof k === "string" && (ALL_TILES as readonly string[]).includes(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k as TileKey);
    }
  }
  return out;
}
