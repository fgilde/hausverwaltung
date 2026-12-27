import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { getDateLocale } from "@/lib/date-locale";
import { dossierPdf } from "@/server/unit-dossier-export";

// Wohnungsakte als PDF; ?locale=de|en|cs|pt-BR wie die Oberfläche.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const q = new URL(req.url).searchParams.get("locale");
  const locale = q === "en" || q === "cs" || q === "pt-BR" ? q : "de";
  const r = await dossierPdf(await actingTenantId(session.user), (await params).id, locale, await getDateLocale(locale));
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${r.filename}"` },
  });
}
