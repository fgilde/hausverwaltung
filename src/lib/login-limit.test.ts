import { beforeEach, describe, expect, it } from "vitest";
import {
  clearTotpAttempts, clientIp, loginWait, MAX_PER_IP, recordLoginAttempt, recordLoginSuccess, recordTotpAttempt, recordUnknown, resetLoginLimits, totpWait,
} from "./login-limit";
import { DEFAULT_LOGIN_POLICY } from "./security-config";

const now = Date.parse("2026-12-10T12:00:00Z");
const P = DEFAULT_LOGIN_POLICY;
const fail = (n: number, email: string, ip: string | null, at = now) => { for (let i = 0; i < n; i++) recordLoginAttempt(email, ip, at); };

beforeEach(() => resetLoginLimits());

describe("Login-Begrenzung", () => {
  it("wartet nach drei Fehlversuchen je Konto und IP, unabhängig von Groß-/Kleinschreibung", () => {
    fail(2, "Admin@Example.org", "10.9.9.9");
    expect(loginWait("ADMIN@example.org", "10.9.9.9", P, now)).toBe(0);
    fail(1, "admin@example.org", "10.9.9.9");
    expect(loginWait("ADMIN@example.org", "10.9.9.9", P, now)).toBe(10_000);
    // von anderswo kommt der Inhaber weiter hinein
    expect(loginWait("admin@example.org", "10.8.8.8", P, now)).toBe(0);
    expect(loginWait("andere@example.org", "10.9.9.9", P, now)).toBe(0);
  });

  it("die Wartezeit läuft ab, der nächste Fehlversuch verdoppelt sie", () => {
    fail(3, "a@b.de", null);
    expect(loginWait("a@b.de", null, P, now + 9_000)).toBe(1_000);
    expect(loginWait("a@b.de", null, P, now + 10_000)).toBe(0);
    fail(1, "a@b.de", null, now + 10_000);
    expect(loginWait("a@b.de", null, P, now + 10_000)).toBe(20_000);
  });

  it("Werte aus den Einstellungen gelten", () => {
    fail(1, "a@b.de", null);
    expect(loginWait("a@b.de", null, { ...P, loginFreeAttempts: 1, loginWaitSeconds: 60 }, now)).toBe(60_000);
  });

  it("bremst eine IP, die viele Konten durchprobiert", () => {
    for (let i = 0; i < MAX_PER_IP; i++) recordLoginAttempt(`user${i}@b.de`, "203.0.113.7", now);
    expect(loginWait("neu@b.de", "203.0.113.7", P, now)).toBe(15 * 60_000);
    expect(loginWait("neu@b.de", "203.0.113.8", P, now)).toBe(0);
  });

  it("richtiges Passwort setzt den Kontozähler zurück", () => {
    fail(5, "a@b.de", null);
    recordLoginSuccess("A@b.de", null);
    expect(loginWait("a@b.de", null, P, now)).toBe(0);
  });

  it("unbekannte Adressen zählen über alle IPs", () => {
    expect([1, 2, 3].map(() => recordUnknown("Nie@example.test", now))).toEqual([1, 2, 3]);
  });

  it("clientIp nimmt den letzten Eintrag aus x-forwarded-for (vom Client mitgeschickte stehen links), sonst x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "10.0.0.1, 198.51.100.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });
});

describe("Zweiter Faktor", () => {
  it("wartet je Konto, endet mit Erfolg", () => {
    for (let i = 0; i < 4; i++) recordTotpAttempt("u1", now);
    expect(totpWait("u1", P, now)).toBe(20_000);
    expect(totpWait("u2", P, now)).toBe(0);
    clearTotpAttempts("u1");
    expect(totpWait("u1", P, now)).toBe(0);
  });
});
