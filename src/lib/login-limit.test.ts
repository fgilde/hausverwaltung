import { describe, it, expect, beforeEach } from "vitest";
import {
  clientIp, loginBlocked, recordLoginAttempt, recordLoginSuccess, resetLoginLimits, MAX_PER_ACCOUNT, MAX_PER_IP,
  clearTotpAttempts, recordTotpAttempt, totpBlocked, MAX_TOTP,
} from "./login-limit";

const now = Date.parse("2026-12-10T12:00:00Z");

beforeEach(() => resetLoginLimits());

describe("Login-Begrenzung", () => {
  it("sperrt ein Konto nach zu vielen Fehlversuchen je IP, unabhängig von Groß-/Kleinschreibung", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) recordLoginAttempt("Admin@Example.org", "10.9.9.9", now);
    expect(loginBlocked("ADMIN@example.org", "10.9.9.9", now)).toBe(true);
    // von anderswo kommt der Inhaber weiter hinein
    expect(loginBlocked("admin@example.org", "10.8.8.8", now)).toBe(false);
    expect(loginBlocked("andere@example.org", "10.9.9.9", now)).toBe(false);
  });

  it("Sperre läuft nach 15 Minuten ab", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) recordLoginAttempt("a@b.de", null, now);
    expect(loginBlocked("a@b.de", null, now + 14 * 60_000)).toBe(true);
    expect(loginBlocked("a@b.de", null, now + 15 * 60_000)).toBe(false);
  });

  it("sperrt eine IP, die viele Konten durchprobiert", () => {
    for (let i = 0; i < MAX_PER_IP; i++) recordLoginAttempt(`user${i}@b.de`, "203.0.113.7", now);
    expect(loginBlocked("neu@b.de", "203.0.113.7", now)).toBe(true);
    expect(loginBlocked("neu@b.de", "203.0.113.8", now)).toBe(false);
  });

  it("erfolgreiche Anmeldung setzt den Kontozähler zurück", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT - 1; i++) recordLoginAttempt("a@b.de", null, now);
    recordLoginSuccess("A@b.de", null);
    recordLoginAttempt("a@b.de", null, now);
    expect(loginBlocked("a@b.de", null, now)).toBe(false);
  });

  it("clientIp nimmt den letzten Eintrag aus x-forwarded-for (vom Client mitgeschickte stehen links), sonst x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "10.0.0.1, 198.51.100.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });
});

describe("Zweiter Faktor", () => {
  it("sperrt je Konto, endet mit Erfolg oder nach 15 Minuten", () => {
    for (let i = 0; i < MAX_TOTP; i++) recordTotpAttempt("u1", now);
    expect(totpBlocked("u1", now)).toBe(true);
    expect(totpBlocked("u2", now)).toBe(false);
    expect(totpBlocked("u1", now + 15 * 60_000)).toBe(false);
    recordTotpAttempt("u3", now);
    clearTotpAttempts("u3");
    expect(totpBlocked("u3", now)).toBe(false);
  });
});
