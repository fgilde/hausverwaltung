import { readStatement } from "@/lib/api-read-ops";
import { plain } from "@/lib/api-model";
import { withToken } from "@/lib/api-rest";

// Betriebskostenabrechnung: ?propertyId=&year=&items=true (festgeschriebener Stand, sonst live berechnet)
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return withToken(req, async (p) => Response.json(plain(await readStatement(p.tenantId, q.get("propertyId") ?? "", Number(q.get("year")), q.get("items") === "true"))));
}
