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
  await trackDownload(session.user, "export", "units");
  const now = new Date();
  const units = await prisma.unit.findMany({
    where: { tenantId: (await actingTenantId(session.user)) },
    include: {
      building: { include: { property: { select: { name: true } } } },
      leases: { include: { renters: { include: { person: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  const rows = units.map((u) => {
    const active = u.leases.find((l) => l.startDate <= now && (!l.endDate || l.endDate >= now));
    return [
      u.building.property.name,
      u.building.name,
      u.label,
      u.type,
      Number(u.area),
      u.rooms == null ? "" : Number(u.rooms),
      u.mea ?? "",
      active ? "vermietet" : "leer",
      active ? active.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ") : "",
    ];
  });
  return csvResponse(
    "einheiten.csv",
    toCsv(["Objekt", "Gebaeude", "Bezeichnung", "Typ", "Flaeche", "Zimmer", "MEA", "Status", "Mieter"], rows),
  );
}
