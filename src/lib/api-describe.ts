import type { ApiPrincipal } from "@/lib/api-auth";
import { ApiWriteError } from "@/lib/api-error";
import { describeReadable } from "@/lib/api-read";
import { ENTITIES, listEntities } from "@/lib/api-write";

/** Alle Entitäten zum Lesen und Schreiben; mit `entity` samt Typen, erlaubten Werten und leerbaren Feldern. */
export function describeEntities(p: Pick<ApiPrincipal, "role">, entity?: string) {
  const readable = describeReadable(p);
  if (entity) {
    const read = readable.find((r) => r.entity === entity);
    if (!read && !ENTITIES.includes(entity)) throw new ApiWriteError(`Unbekannte Entität: ${entity}. Möglich: ${[...new Set([...ENTITIES, ...readable.map((r) => r.entity)])].sort().join(", ")}`, 404);
    return { ...(ENTITIES.includes(entity) ? listEntities(entity)[0] : { entity, creatable: false, updatable: false }), read: read ?? null };
  }
  const writable = listEntities();
  return [
    ...writable.map((w) => ({ ...w, readable: readable.some((r) => r.entity === w.entity) })),
    ...readable.filter((r) => !ENTITIES.includes(r.entity)).map((r) => ({ entity: r.entity, readable: true, creatable: false, updatable: false, writable: false, fields: r.fields, required: [], relations: [] })),
  ];
}
