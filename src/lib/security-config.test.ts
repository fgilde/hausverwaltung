import { describe, expect, it } from "vitest";
import { DEFAULT_LOGIN_POLICY, isLocked, parseSecurityConfig, SECURITY_FIELDS, SECURITY_KEYS, waitAfter } from "./security-config";

describe("waitAfter", () => {
  it("drei Versuche frei, dann 10 s, jeweils verdoppelt, höchstens 10 Minuten", () => {
    expect([1, 2, 3, 4, 5, 8, 9, 10, 500].map((n) => waitAfter(n, DEFAULT_LOGIN_POLICY) / 1000)).toEqual([0, 0, 10, 20, 40, 320, 600, 600, 600]);
  });
});

describe("parseSecurityConfig", () => {
  const ok: Record<string, string> = Object.fromEntries(SECURITY_KEYS.map((k) => [k, String(SECURITY_FIELDS[k].def)]));
  it("nimmt die Standardwerte an", () => expect(parseSecurityConfig((k) => ok[k])).toHaveProperty("data.loginFreeAttempts", 3));
  it.each([["passwordMinLength", "6"], ["loginWaitSeconds", "0"], ["loginFreeAttempts", ""], ["loginWaitMaxMinutes", "1.5"], ["sessionMaxDays", "-1"], ["loginLockAfter", "1e1"]])("%s = %s abgelehnt", (key, value) => {
    expect(parseSecurityConfig((k) => ({ ...ok, [key]: value })[k])).toEqual({ invalid: key });
  });
});

it("isLocked nur bei eingeschalteter Sperre", () => {
  expect(isLocked({ lockedAt: new Date() }, { loginLockAfter: 10 })).toBe(true);
  expect(isLocked({ lockedAt: new Date() }, { loginLockAfter: 0 })).toBe(false);
  expect(isLocked({ lockedAt: null }, { loginLockAfter: 10 })).toBe(false);
});
