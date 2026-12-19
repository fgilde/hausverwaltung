// Verteilerkreis einer Kostenposition: welche Einheiten tragen sie? Reine Funktion, für die
// Betriebskostenabrechnung und die WEG-Jahresabrechnung.
// - Untergemeinschaft (#42): nur deren Einheiten
// - Gebäude: nur Einheiten dieses Gebäudes (Objekt mit mehreren Häusern, z. B. Haupt- und Nebenhaus)
// - Einheitstypen (#105): nur Einheiten dieser Typen
// Mehrere Angaben gelten zusammen (Schnittmenge).

export interface ScopeUnit {
  id: string;
  subcommunityId?: string | null;
  buildingId?: string | null;
  type?: string | null;
}

export interface CostScope {
  subcommunityId?: string | null;
  buildingId?: string | null;
  unitTypes?: string[] | null;
}

/** IDs der Einheiten, die die Position tragen; undefined = alle Einheiten des Objekts. */
export function costScopeUnitIds(units: ScopeUnit[], c: CostScope): string[] | undefined {
  const types = c.unitTypes ?? [];
  if (!c.subcommunityId && !c.buildingId && types.length === 0) return undefined;
  return units
    .filter(
      (u) =>
        (!c.subcommunityId || u.subcommunityId === c.subcommunityId) &&
        (!c.buildingId || u.buildingId === c.buildingId) &&
        (types.length === 0 || (u.type != null && types.includes(u.type))),
    )
    .map((u) => u.id);
}
