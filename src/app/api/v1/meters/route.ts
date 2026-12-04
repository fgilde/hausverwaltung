import { authenticateBearer, unauthorized } from "@/lib/api-auth";
import { listMeters } from "@/lib/api-data";

// Ablesehistorie (#141): ?meterId=&since=YYYY-MM-DD&until=YYYY-MM-DD&limit=
export async function GET(req: Request) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  const q = new URL(req.url).searchParams;
  const limit = Number(q.get("limit")) || undefined;
  return Response.json(
    await listMeters(p.tenantId, { meterId: q.get("meterId") ?? undefined, since: q.get("since") ?? undefined, until: q.get("until") ?? undefined, limit }),
  );
}
