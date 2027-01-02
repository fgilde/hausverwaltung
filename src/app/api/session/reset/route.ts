import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signedInSession, signOut } from "@/auth";
import { ACTING_TENANT_COOKIE, actingTenantId } from "@/lib/acting-tenant";
import { sessionStillValid } from "@/lib/rbac";

// Sitzung beenden, deren Benutzer oder Mandant es nicht mehr gibt (z. B. nach dem Zurücksetzen oder
// Wiederherstellen der Datenbank). requireUser leitet hierher; danach erscheint der Login mit Hinweis.
export async function GET() {
  // Gültige Sitzungen bleiben: sonst könnte eine fremde Seite per eingebettetem GET abmelden.
  const u = (await signedInSession())?.user;
  if (u && (await sessionStillValid(u.id, await actingTenantId(u)))) redirect("/");
  // sonst zeigt das Cookie eines Instanz-Admins weiter auf einen gelöschten Mandanten und meldet nach jedem Login wieder ab
  (await cookies()).delete(ACTING_TENANT_COOKIE);
  await signOut({ redirectTo: "/login?error=stale" });
}
