import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUrl, totpCode, totpStep, verifyTotp } from "./totp";

// Schlüssel und Zeitpunkte aus RFC 6238, Anhang B (SHA-1, letzte 6 Stellen)
const secret = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it.each([[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]])("RFC 6238 bei %i s", (s, code) => {
    expect(totpCode(secret, totpStep(s * 1000))).toBe(code);
  });

  it("Base32 hin und zurück, auch klein und mit Leerzeichen", () => {
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv").toString()).toBe("12345");
    expect(base32Decode(generateTotpSecret())).toHaveLength(20);
  });

  it("ein Schritt Abweichung gilt, zwei nicht", () => {
    const now = 1_800_000_000_000, step = totpStep(now);
    for (const d of [-1, 0, 1]) expect(verifyTotp(secret, totpCode(secret, step + d), null, now)).toBe(step + d);
    for (const d of [-2, 2]) expect(verifyTotp(secret, totpCode(secret, step + d), null, now)).toBeNull();
  });

  it("jeder Code gilt nur einmal, auch kein älterer danach", () => {
    const now = 1_800_000_000_000, step = totpStep(now);
    expect(verifyTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step - 1), step, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step + 1), step, now)).toBe(step + 1);
  });

  it("nur sechs Ziffern", () => {
    for (const c of ["", "12345", "1234567", "abcdef"]) expect(verifyTotp(secret, c)).toBeNull();
  });

  it("Notfallcodes: eindeutig, Hash unabhängig von Schreibweise, je Benutzer verschieden", () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    expect(hashRecoveryCode("u1", codes[0].toUpperCase().replace("-", " "))).toBe(hashRecoveryCode("u1", codes[0]));
    expect(hashRecoveryCode("u2", codes[0])).not.toBe(hashRecoveryCode("u1", codes[0]));
  });

  it("otpauth-Adresse", () => {
    expect(otpauthUrl("ABC", "a@example.test", "Haus: Muster")).toBe("otpauth://totp/Haus%20%20Muster:a%40example.test?secret=ABC&issuer=Haus%20%20Muster");
  });
});
