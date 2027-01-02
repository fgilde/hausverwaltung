import { trackDownload } from "@/server/security-alerts";
import { auth } from "@/auth";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { toCsv, csvResponse } from "@/lib/csv";

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  // Portal-Rollen (Mieter/Eigentümer/Handwerker) bekommen keine Mandanten-Exporte.
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  await trackDownload(session.user, "export", "properties");

  const props = await prisma.property.findMany({
    where: { tenantId: (await actingTenantId(session.user)) },
    include: { buildings: { include: { _count: { select: { units: true } } } } },
    orderBy: { name: "asc" },
  });

  const rows = props.map((p) => [
    p.name,
    p.type,
    p.management,
    p.street,
    p.zip,
    p.city,
    p.buildings.reduce((a, b) => a + b._count.units, 0),
  ]);
  return csvResponse("objekte.csv", toCsv(["Name", "Typ", "Verwaltung", "Strasse", "PLZ", "Ort", "Einheiten"], rows));
}
