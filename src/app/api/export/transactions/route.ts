import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { transactionsPdf } from "@/server/transactions-pdf";

// Umsatzliste als PDF mit denselben Filtern wie in der Oberfläche (#395); alle Treffer, nicht nur eine Seite.
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const locale = q.locale === "en" || q.locale === "pt-BR" ? q.locale : "de";
  const r = await transactionsPdf(await actingTenantId(session.user), q, locale);
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(r.filename)}` },
  });
}
