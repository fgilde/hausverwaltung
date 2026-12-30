import { authenticateBearer, unauthorized, type ApiPrincipal } from "@/lib/api-auth";
import { ApiWriteError } from "@/lib/api-error";
import { readList } from "@/lib/api-read";

/** Query-Parameter als Objekt; mehrfach angegebene als Liste. */
export function queryArgs(req: Request): Record<string, unknown> {
  const q = new URL(req.url).searchParams;
  return Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k).length > 1 ? q.getAll(k) : q.get(k)]));
}

/** Route mit API-Token: Anmeldung prüfen, Fehler als {error} mit passendem Status. */
export async function withToken(req: Request, run: (p: ApiPrincipal) => Promise<Response>): Promise<Response> {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  try {
    return await run(p);
  } catch (e) {
    if (e instanceof ApiWriteError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

const paged = (rows: unknown, total: number) => Response.json(rows, { headers: { "X-Total-Count": String(total) } });

/** Aufbereitete Liste als Array; ohne limit alles, Gesamtzahl in X-Total-Count. */
export const listRoute = (name: string) => (req: Request) =>
  withToken(req, async (p) => {
    const r = await readList(p, name, queryArgs(req));
    return paged(r.rows, r.total);
  });
