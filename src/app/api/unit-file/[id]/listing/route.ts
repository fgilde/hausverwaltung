import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { listingZip } from "@/server/unit-dossier-export";

// Inserat der Wohnung als ZIP: Text, OpenImmo-XML, Fotos „für Inserat“.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const r = await listingZip(await actingTenantId(session.user), (await params).id);
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(r.zip as BodyInit, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${r.filename}"` },
  });
}
