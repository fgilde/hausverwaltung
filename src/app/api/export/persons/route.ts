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
  await trackDownload(session.user, "export", "persons");
  const persons = await prisma.person.findMany({
    where: { tenantId: (await actingTenantId(session.user)) },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const rows = persons.map((p) => [p.firstName, p.lastName, p.email ?? "", p.phone ?? "", p.type, p.note ?? "", p.iban ?? "", p.accountHolder ?? "", p.address ?? ""]);
  return csvResponse("personen.csv", toCsv(["firstName", "lastName", "email", "phone", "type", "note", "iban", "accountHolder", "address"], rows));
}
