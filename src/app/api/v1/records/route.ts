import { describeEntities } from "@/lib/api-describe";
import { withToken } from "@/lib/api-rest";

// Schema-Discovery: lesbare und schreibbare Entitäten; ?entity= mit Typen, Werten und leerbaren Feldern.
export function GET(req: Request) {
  return withToken(req, async (p) => Response.json(describeEntities(p, new URL(req.url).searchParams.get("entity") ?? undefined)));
}
