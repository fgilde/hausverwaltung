import { authenticateBearer, unauthorized } from "@/lib/api-auth";
import { listCosts } from "@/lib/api-data";

// Kostenpositionen (#135): ?propertyId=&year=
export async function GET(req: Request) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  const q = new URL(req.url).searchParams;
  return Response.json(await listCosts(p.tenantId, { propertyId: q.get("propertyId") ?? undefined, year: Number(q.get("year")) || undefined }));
}
