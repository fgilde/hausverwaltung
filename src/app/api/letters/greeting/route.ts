import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { greetingFromForm, greetingPreview } from "@/server/letters";

// Begrüßung im Brief-Dialog (#170): Beispiel und Empfänger ohne Anrede, nichts wird gespeichert.
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const fd = await req.formData();
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const audience = s("audience") === "EIGENTUEMER" ? "EIGENTUEMER" : s("audience") === "MIETER" ? "MIETER" : null;
  const tenantId = await actingTenantId(session.user);
  const { style, custom } = greetingFromForm(fd);
  return Response.json(await greetingPreview(tenantId, { personId: s("personId"), propertyId: s("propertyId"), audience }, { style, custom }));
}
