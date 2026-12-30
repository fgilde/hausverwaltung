import { supportsEuroExports } from "@/lib/currency";
import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { roleAllows } from "@/lib/rbac";
import { toPain008 } from "@/lib/adapters/sepa";
import { sepaCollection, sepaMissing } from "@/server/sepa";

const text = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, ["VERWALTER", "BUCHHALTUNG"]))
    return new Response("Forbidden", { status: 403 });

  const tenantId = (await actingTenantId(session.user));
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });

  if (!tenant || !supportsEuroExports(tenant.currency)) {
    return new Response("SEPA export is available only for EUR", { status: 403 });
  }
  const missing = await sepaMissing(tenantId);
  if (missing) return text(missing, 409);
  const run = await sepaCollection(tenantId);
  if ("error" in run) return text(run.error, 409);
  if (!run.groups.length) return text("Keine fälligen offenen Posten mit aktivem SEPA-Mandat", 409);

  const now = new Date();
  const xml = toPain008(run.groups, {
    initiator: tenant.name, creditorId: tenant.sepaCreditorId!, msgId: `HAVEWA-${now.getTime()}`, createdAt: now, collectAt: run.collectAt,
  });
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="sepa-lastschrift.xml"`,
    },
  });
}
