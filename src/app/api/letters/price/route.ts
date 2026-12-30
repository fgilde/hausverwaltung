import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { estimateLetterPrice } from "@/server/letter-price";

// Kosten eines Briefversands laut Pingen, aus den Formularfeldern des Versanddialogs.
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const tenantId = await actingTenantId(session.user);
  try {
    const price = await estimateLetterPrice(tenantId, await req.formData());
    return Response.json(price ?? { none: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) });
  }
}
