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
  await trackDownload(session.user, "export", "tickets");
  const tickets = await prisma.ticket.findMany({
    where: { tenantId: (await actingTenantId(session.user)) },
    include: { property: { select: { name: true } }, assignee: { select: { name: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  const rows = tickets.map((t) => [
    t.title,
    t.category,
    t.status,
    t.priority,
    t.property?.name ?? "",
    t.assignee?.name ?? "",
    t.dueDate ? t.dueDate.toISOString().slice(0, 10) : "",
    t.timeSpentMin,
  ]);
  return csvResponse(
    "tickets.csv",
    toCsv(["Titel", "Kategorie", "Status", "Prioritaet", "Objekt", "Zustaendig", "Faellig", "ZeitMin"], rows),
  );
}
