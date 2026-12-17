import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { sessionStillValid } from "@/lib/rbac";

// Sitzung beenden, deren Benutzer oder Mandant es nicht mehr gibt (z. B. nach dem Zurücksetzen oder
// Wiederherstellen der Datenbank). requireUser leitet hierher; danach erscheint der Login mit Hinweis.
export async function GET() {
  // Gültige Sitzungen bleiben: sonst könnte eine fremde Seite per eingebettetem GET abmelden.
  const u = (await auth())?.user;
  if (u && (await sessionStillValid(u.id, await actingTenantId(u)))) redirect("/");
  await signOut({ redirectTo: "/login?error=stale" });
}
