import "server-only";
import { recordBuildingError } from "@/lib/building-scope";

/**
 * Gebäude aus einem Formular (Feld buildingId) für Dokument, Notiz oder Termin: fehlt das Feld,
 * bleibt die Zuordnung unverändert ({}); mit Wohnung zählt deren Haus (null); sonst muss das Haus
 * zum Objekt gehören.
 */
export async function formBuilding(
  tenantId: string,
  fd: FormData,
  propertyId: string | null | undefined,
  unitId?: string | null,
): Promise<{ data: { buildingId?: string | null } } | { error: string }> {
  if (!fd.has("buildingId")) return { data: {} };
  const buildingId = String(fd.get("buildingId") ?? "").trim() || null;
  if (!buildingId || unitId) return { data: { buildingId: null } };
  const error = await recordBuildingError(tenantId, propertyId, buildingId);
  return error ? { error } : { data: { buildingId } };
}
