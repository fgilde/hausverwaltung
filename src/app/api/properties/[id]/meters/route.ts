import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { getDateLocale } from "@/lib/date-locale";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { meterReadingsResponse } from "@/server/meter-readings-pdf";

// Zählerstände eines Objekts als PDF; ?status=active|removed|all, ?locale=de|en|pt-BR.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  return meterReadingsResponse(req, await actingTenantId(session.user), { propertyId: (await params).id }, getDateLocale);
}
