import { describe, it, expect } from "vitest";
import { passwordVersion, sessionCheck, totpSetupMissing, type SessionUserRow } from "./session-check";

const row: SessionUserRow = {
  role: "VERWALTER",
  tenantId: "t1",
  locale: "de",
  superAdmin: false,
  passwordHash: "$2a$10$abc",
  sessionsRevokedAt: null,
};
const loginAt = Date.parse("2026-12-01T10:00:00Z");
const token = { loginAt, pwv: passwordVersion(row.passwordHash) };

describe("sessionCheck", () => {
  it("liefert Rolle, Mandant und Instanz-Admin aus der DB", () => {
    expect(sessionCheck({ ...row, role: "MIETER", superAdmin: true }, token)).toEqual({
      role: "MIETER", tenantId: "t1", locale: "de", superAdmin: true,
    });
  });

  it("gelöschter Benutzer beendet die Sitzung", () => {
    expect(sessionCheck(null, token)).toBeNull();
  });

  it("geändertes Passwort beendet die Sitzung", () => {
    expect(sessionCheck({ ...row, passwordHash: "$2a$10$neu" }, token)).toBeNull();
  });

  it("Token ohne Passwortstand (vor dieser Prüfung ausgestellt) gilt nicht mehr", () => {
    expect(sessionCheck(row, { loginAt })).toBeNull();
  });

  it("widerrufene Sitzungen: nur Anmeldungen vor dem Widerruf enden", () => {
    const revoked = { ...row, sessionsRevokedAt: new Date(loginAt + 1000) };
    expect(sessionCheck(revoked, token)).toBeNull();
    expect(sessionCheck(revoked, { ...token, loginAt: loginAt + 2000 })).not.toBeNull();
  });

  it("Anmeldung gilt höchstens so lange wie eingestellt", () => {
    const limited = { ...row, tenant: { totpRoles: [], sessionMaxDays: 7 } };
    expect(sessionCheck(limited, token, loginAt + 6 * 86_400_000)).not.toBeNull();
    expect(sessionCheck(limited, token, loginAt + 7 * 86_400_000)).toBeNull();
    expect(sessionCheck({ ...limited, tenant: { totpRoles: [], sessionMaxDays: 0 } }, token, loginAt + 999 * 86_400_000)).not.toBeNull();
  });

  it("passwordVersion ist stabil und je Hash verschieden", () => {
    expect(passwordVersion("a")).toBe(passwordVersion("a"));
    expect(passwordVersion("a")).not.toBe(passwordVersion("b"));
    expect(passwordVersion("a")).toHaveLength(16);
  });
});

describe("totpSetupMissing", () => {
  const forced = { ...row, tenant: { totpRoles: ["VERWALTER" as const] } };
  it("nur wenn für die Rolle Pflicht und noch nicht eingerichtet", () => {
    expect(totpSetupMissing(forced, false)).toBe(true);
    expect(totpSetupMissing({ ...forced, totpEnabledAt: new Date() }, false)).toBe(false);
    expect(totpSetupMissing({ ...forced, role: "MIETER" }, false)).toBe(false);
    expect(totpSetupMissing(row, false)).toBe(false);
    expect(totpSetupMissing(null, false)).toBe(false);
  });
  it("nicht bei SSO: dort prüft der Identity Provider", () => {
    expect(totpSetupMissing(forced, true)).toBe(false);
  });
});
