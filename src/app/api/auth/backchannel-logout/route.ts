import { prisma } from "@/lib/prisma";
import { verifyLogoutToken } from "@/lib/sso";

// Back-Channel-Logout (#149): der IdP meldet hier das Abmelden eines Benutzers (OpenID Back-Channel
// Logout 1.0). Die SSO-Sitzungen des Benutzers enden beim nächsten Seitenaufruf.
// Beim IdP als Back-Channel-Logout-URL eintragen: https://<host>/api/auth/backchannel-logout
const noStore = { "Cache-Control": "no-store" };

export async function POST(req: Request) {
  const fd = await req.formData().catch(() => null);
  const token = fd?.get("logout_token");
  if (typeof token !== "string") return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  let ids: { sub?: string; sid?: string };
  try {
    ids = await verifyLogoutToken(token);
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400, headers: noStore });
  }
  await prisma.user.updateMany({
    where: { OR: [...(ids.sub ? [{ ssoSub: ids.sub }] : []), ...(ids.sid ? [{ ssoSid: ids.sid }] : [])] },
    data: { sessionsRevokedAt: new Date() },
  });
  return new Response(null, { status: 200, headers: noStore });
}
