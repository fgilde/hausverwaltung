import { redirect } from "next/navigation";
import { signedInSession } from "@/auth";
import { prisma } from "@/lib/prisma";

// Landing route for "/de" (and "/en"). Outside the (admin) group so it isn't
// subject to that group's requireUser() guard.
// - Authenticated  -> app dashboard.
// - Unauthenticated + Demo-Daten geseedet -> öffentliche Marketing-Seite.
// - Unauthenticated ohne Demo (echte Installation) -> Login (bzw. Setup-Wizard).
export default async function LocaleRootPage() {
  const session = await signedInSession();
  if (session?.user) redirect(session.user.totpSetup ? "/two-factor" : "/dashboard");

  const demo = await prisma.tenant.findFirst({ where: { isDemo: true }, select: { id: true } });
  redirect(demo ? "/marketing/index.html" : "/login");
}
