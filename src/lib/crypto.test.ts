import { describe, it, expect, beforeAll } from "vitest";
import { encryptSecret, decryptSecret } from "./crypto";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-crypto";
});

describe("encryptSecret/decryptSecret", () => {
  it("roundtrip", () => {
    const plain = "-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----";
    const enc = encryptSecret(plain);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain("abc123");
    expect(decryptSecret(enc)).toBe(plain);
  });

  it("verschiedene IVs je Aufruf", () => {
    expect(encryptSecret("x")).not.toBe(encryptSecret("x"));
  });

  it("manipuliertes Ciphertext wirft (GCM-Tag)", () => {
    const enc = encryptSecret("geheim");
    const broken = "v1:" + Buffer.from("00".repeat(40), "hex").toString("base64");
    expect(() => decryptSecret(broken)).toThrow();
  });

  it("ohne AUTH_SECRET in Produktion kein Ersatzschlüssel", () => {
    const env = process.env as Record<string, string | undefined>;
    const { AUTH_SECRET, NODE_ENV } = env;
    try {
      delete env.AUTH_SECRET;
      env.NODE_ENV = "production";
      expect(() => encryptSecret("x")).toThrow("AUTH_SECRET");
    } finally {
      env.AUTH_SECRET = AUTH_SECRET;
      env.NODE_ENV = NODE_ENV;
    }
  });
});

describe("Zugangsdaten des Mandanten", () => {
  it("verschlüsselt, liest Altbestand im Klartext, nicht doppelt", async () => {
    const { isSealed, openSecret, sealSecret } = await import("./crypto");
    const s = sealSecret("geheim");
    expect(s).not.toContain("geheim");
    expect(sealSecret(s)).toBe(s);
    expect(openSecret(s)).toBe("geheim");
    expect(openSecret("klartext")).toBe("klartext");
    expect(openSecret(null)).toBeNull();
    expect(isSealed("v1:kurz")).toBe(false);
    expect(isSealed(sealSecret("x"))).toBe(true);
  });
});
