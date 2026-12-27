import { describe, it, expect, beforeEach } from "vitest";
import {
  clientIp, loginBlocked, recordLoginFailure, recordLoginSuccess, resetLoginLimits, MAX_PER_ACCOUNT, MAX_PER_IP,
} from "./login-limit";

const now = Date.parse("2026-12-10T12:00:00Z");

beforeEach(() => resetLoginLimits());

describe("Login-Begrenzung", () => {
  it("sperrt ein Konto nach zu vielen Fehlversuchen, unabhängig von Groß-/Kleinschreibung und IP", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT - 1; i++) recordLoginFailure("Admin@Example.org", `10.0.0.${i}`, now);
    expect(loginBlocked("admin@example.org", "10.9.9.9", now)).toBe(false);
    recordLoginFailure("admin@example.org", "10.9.9.9", now);
    expect(loginBlocked("ADMIN@example.org", "10.8.8.8", now)).toBe(true);
    expect(loginBlocked("andere@example.org", "10.8.8.8", now)).toBe(false);
  });

  it("Sperre läuft nach 15 Minuten ab", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT; i++) recordLoginFailure("a@b.de", null, now);
    expect(loginBlocked("a@b.de", null, now + 14 * 60_000)).toBe(true);
    expect(loginBlocked("a@b.de", null, now + 15 * 60_000)).toBe(false);
  });

  it("sperrt eine IP, die viele Konten durchprobiert", () => {
    for (let i = 0; i < MAX_PER_IP; i++) recordLoginFailure(`user${i}@b.de`, "203.0.113.7", now);
    expect(loginBlocked("neu@b.de", "203.0.113.7", now)).toBe(true);
    expect(loginBlocked("neu@b.de", "203.0.113.8", now)).toBe(false);
  });

  it("erfolgreiche Anmeldung setzt den Kontozähler zurück", () => {
    for (let i = 0; i < MAX_PER_ACCOUNT - 1; i++) recordLoginFailure("a@b.de", null, now);
    recordLoginSuccess("A@b.de");
    recordLoginFailure("a@b.de", null, now);
    expect(loginBlocked("a@b.de", null, now)).toBe(false);
  });

  it("clientIp nimmt den ersten Eintrag aus x-forwarded-for, sonst x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(undefined)).toBeNull();
  });
});
