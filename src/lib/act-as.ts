import { AsyncLocalStorage } from "node:async_hooks";
import type { Session } from "next-auth";
import type { ApiPrincipal } from "@/lib/api-auth";

// REST und MCP rufen dieselben Server Actions und PDF-/Export-Routen auf wie die Oberfläche. Diese fragen
// auth(); innerhalb von actAs() liefert auth() den Benutzer des API-Tokens statt der Browser-Sitzung.
// Am globalThis, damit alle Server-Bundles denselben Kontext sehen.
const g = globalThis as unknown as { __havewaActAs?: AsyncLocalStorage<Session> };
const store = (g.__havewaActAs ??= new AsyncLocalStorage<Session>());

export const actingSession = (): Session | undefined => store.getStore();

/** Führt `fn` als Benutzer des API-Tokens aus: gleiche Rolle, gleicher Mandant, nie Instanz-Admin. */
export function actAs<T>(p: ApiPrincipal, fn: () => Promise<T>): Promise<T> {
  const session = {
    user: { id: p.userId, tenantId: p.tenantId, role: p.role, name: p.name, email: p.email ?? null, locale: "de", superAdmin: false },
    expires: new Date(Date.now() + 3_600_000).toISOString(),
  } as unknown as Session;
  return store.run(session, fn);
}
