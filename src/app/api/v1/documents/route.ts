import { authenticateBearer, unauthorized } from "@/lib/api-auth";
import { listDocuments } from "@/lib/api-data";

export async function GET(req: Request) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  return Response.json(await listDocuments(p.tenantId, { q: new URL(req.url).searchParams.get("q") ?? undefined }));
}
