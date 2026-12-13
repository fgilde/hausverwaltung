import { signOut } from "@/auth";

// Sitzung beenden, deren Benutzer oder Mandant es nicht mehr gibt (z. B. nach dem Zurücksetzen oder
// Wiederherstellen der Datenbank). requireUser leitet hierher; danach erscheint der Login mit Hinweis.
export async function GET() {
  await signOut({ redirectTo: "/login?error=stale" });
}
