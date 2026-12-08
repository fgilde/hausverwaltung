import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { logoutTokenClaims, ssoLogoutUrl, verifyLogoutToken } = await import("./sso");

const ISSUER = "https://id.example/realms/hv";
const EVENT = { "http://schemas.openid.net/event/backchannel-logout": {} };
let key: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  key = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  vi.stubEnv("OIDC_ISSUER", ISSUER);
  vi.stubEnv("OIDC_CLIENT_ID", "havewa");
  vi.stubEnv("OIDC_CLIENT_SECRET", "sec");
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith("/.well-known/openid-configuration"))
      return Response.json({ issuer: ISSUER, end_session_endpoint: `${ISSUER}/logout`, jwks_uri: `${ISSUER}/certs` });
    if (u.endsWith("/certs")) return Response.json({ keys: [jwk] });
    return new Response("nope", { status: 404 });
  }));
});
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const sign = (claims: Record<string, unknown>, aud = "havewa") =>
  new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(ISSUER).setAudience(aud).setIssuedAt().sign(key);

describe("Single Logout (#149)", () => {
  it("Abmelde-URL des IdP mit id_token_hint und Rücksprung", async () => {
    const u = new URL((await ssoLogoutUrl("tok", "https://hv.example/de/login"))!);
    expect(u.origin + u.pathname).toBe(`${ISSUER}/logout`);
    expect(u.searchParams.get("id_token_hint")).toBe("tok");
    expect(u.searchParams.get("client_id")).toBe("havewa");
    expect(u.searchParams.get("post_logout_redirect_uri")).toBe("https://hv.example/de/login");
  });

  it("gültiges Logout-Token liefert sub und sid", async () => {
    expect(await verifyLogoutToken(await sign({ sub: "u-1", sid: "s-1", events: EVENT }))).toEqual({ sub: "u-1", sid: "s-1" });
  });

  it("fremder Empfänger oder fehlendes Event wird abgelehnt", async () => {
    await expect(verifyLogoutToken(await sign({ sub: "u-1", events: EVENT }, "andere-app"))).rejects.toThrow();
    await expect(verifyLogoutToken(await sign({ sub: "u-1" }))).rejects.toThrow(/events/);
  });

  it("nonce verboten, sub oder sid Pflicht", () => {
    expect(() => logoutTokenClaims({ events: EVENT, sub: "x", nonce: "n" })).toThrow(/nonce/);
    expect(() => logoutTokenClaims({ events: EVENT })).toThrow(/sub oder sid/);
  });
});
