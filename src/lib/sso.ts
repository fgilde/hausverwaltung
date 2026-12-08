import { prisma } from "@/lib/prisma";

// Generisches OIDC/SSO (Authentik, Keycloak, …). Sicherheitsmodell: SSO meldet
// NUR bereits im System angelegte Benutzer an (Abgleich per E-Mail). Es gibt
// KEIN mandantenübergreifendes Auto-Provisioning — Rolle und Mandant kommen aus
// dem vorhandenen Benutzer. So bleibt die Mandantentrennung gewahrt.

export type OidcConfig = {
  id: "oidc";
  name: string;
  type: "oidc";
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** PKCE + state (#112): manche IdPs (z. B. Pocket ID) verlangen state */
  checks: ("pkce" | "state")[];
};

/** Liefert die OIDC-Provider-Konfiguration aus der Umgebung oder null (deaktiviert). */
export function oidcConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OidcConfig | null {
  const issuer = env.OIDC_ISSUER?.trim();
  const clientId = env.OIDC_CLIENT_ID?.trim();
  const clientSecret = env.OIDC_CLIENT_SECRET?.trim();
  if (!issuer || !clientId || !clientSecret) return null;
  return {
    id: "oidc",
    name: env.OIDC_NAME?.trim() || "SSO",
    type: "oidc",
    issuer,
    clientId,
    clientSecret,
    checks: ["pkce", "state"],
  };
}

export const isSsoEnabled = () => oidcConfigFromEnv() !== null;

/**
 * Anmeldung per E-Mail/Passwort (#101). AUTH_PASSWORD_LOGIN=false schaltet sie ab, aber nur
 * wenn SSO eingerichtet ist: sonst käme niemand mehr hinein.
 */
export function passwordLoginEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AUTH_PASSWORD_LOGIN?.trim().toLowerCase() !== "false" || oidcConfigFromEnv(env) === null;
}

/** OIDC_AUTO_LOGIN=true: Login-Seite leitet sofort zum Identity Provider weiter (#101). */
export function ssoAutoLogin(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.OIDC_AUTO_LOGIN?.trim().toLowerCase() === "true" && oidcConfigFromEnv(env) !== null;
}

/** Bestehenden Benutzer per E-Mail (case-insensitive) auflösen. */
export async function resolveSsoUser(email: string | null | undefined) {
  const e = email?.trim();
  if (!e) return null;
  return prisma.user.findFirst({
    where: { email: { equals: e, mode: "insensitive" } },
    select: { id: true, email: true, name: true, role: true, tenantId: true, locale: true, superAdmin: true },
  });
}

// --- Single Logout (#149) ---

type Discovery = { issuer?: string; end_session_endpoint?: string; jwks_uri?: string };
let discovery: { issuer: string; at: number; value: Promise<Discovery> } | null = null;

/** OpenID-Konfiguration des IdP, eine Stunde zwischengespeichert. */
function oidcDiscovery(cfg: OidcConfig): Promise<Discovery> {
  if (discovery?.issuer === cfg.issuer && Date.now() - discovery.at < 3_600_000) return discovery.value;
  const value = fetch(`${cfg.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(5000) }).then((r) => {
    if (!r.ok) throw new Error(`OIDC-Discovery: HTTP ${r.status}`);
    return r.json() as Promise<Discovery>;
  });
  discovery = { issuer: cfg.issuer, at: Date.now(), value };
  value.catch(() => (discovery = null)); // Fehler nicht zwischenspeichern
  return value;
}

/**
 * Abmelde-URL des IdP (RP-Initiated Logout): beendet auch die Sitzung beim IdP und leitet
 * danach zurück. null = kein SSO oder der IdP bietet keinen end_session_endpoint.
 */
export async function ssoLogoutUrl(idToken: string | undefined, postLogoutRedirect: string) {
  const cfg = oidcConfigFromEnv();
  if (!cfg) return null;
  const d = await oidcDiscovery(cfg).catch(() => null);
  if (!d?.end_session_endpoint) return null;
  const u = new URL(d.end_session_endpoint);
  if (idToken) u.searchParams.set("id_token_hint", idToken);
  u.searchParams.set("client_id", cfg.clientId);
  u.searchParams.set("post_logout_redirect_uri", postLogoutRedirect);
  return u.toString();
}

const BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";

/** Pflichtangaben eines Logout-Tokens (OpenID Back-Channel Logout 1.0, 2.6) nach der Signaturprüfung. */
export function logoutTokenClaims(payload: Record<string, unknown>) {
  const events = payload.events;
  if (!events || typeof events !== "object" || !(BACKCHANNEL_EVENT in events)) throw new Error("events fehlt");
  if ("nonce" in payload) throw new Error("nonce nicht erlaubt");
  const sub = typeof payload.sub === "string" && payload.sub ? payload.sub : undefined;
  const sid = typeof payload.sid === "string" && payload.sid ? payload.sid : undefined;
  if (!sub && !sid) throw new Error("sub oder sid fehlt");
  return { sub, sid };
}

let jwks: { uri: string; set: ReturnType<typeof import("jose").createRemoteJWKSet> } | null = null;

/** Logout-Token des IdP prüfen (Signatur über JWKS, Aussteller, Empfänger, Alter). Wirft bei ungültigem Token. */
export async function verifyLogoutToken(token: string) {
  const cfg = oidcConfigFromEnv();
  if (!cfg) throw new Error("SSO nicht eingerichtet");
  const d = await oidcDiscovery(cfg);
  if (!d.jwks_uri) throw new Error("IdP ohne jwks_uri");
  const { createRemoteJWKSet, jwtVerify } = await import("jose");
  if (jwks?.uri !== d.jwks_uri) jwks = { uri: d.jwks_uri, set: createRemoteJWKSet(new URL(d.jwks_uri)) };
  const { payload } = await jwtVerify(token, jwks.set, { issuer: d.issuer ?? cfg.issuer, audience: cfg.clientId, maxTokenAge: "10m" });
  return logoutTokenClaims(payload);
}

/** Wurde die SSO-Sitzung (begonnen um loginAt) per Back-Channel-Logout beendet? */
export async function ssoSessionRevoked(userId: string | undefined, loginAt: unknown) {
  if (!userId) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { sessionsRevokedAt: true } });
  return !!u?.sessionsRevokedAt && u.sessionsRevokedAt.getTime() > (typeof loginAt === "number" ? loginAt : 0);
}
