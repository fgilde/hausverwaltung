import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { paymentListPdf } from "@/server/payment-list-pdf";

// Zahlungsliste eines Mietvertrags als PDF (#382); ?year=2026 nur dieses Jahr.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const year = Number(new URL(req.url).searchParams.get("year")) || undefined;
  const r = await paymentListPdf(await actingTenantId(session.user), (await params).id, year);
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(r.filename)}` },
  });
}
