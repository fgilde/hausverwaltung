import { authenticateBearer, unauthorized } from "@/lib/api-auth";
import { createPerson } from "@/lib/api-data";
import { listRoute } from "@/lib/api-rest";

export const GET = listRoute("persons");

export async function POST(req: Request) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  const body = await req.json().catch(() => null);
  if (!body?.lastName) {
    return Response.json({ error: "lastName erforderlich" }, { status: 400 });
  }
  return Response.json(await createPerson(p.tenantId, body), { status: 201 });
}
