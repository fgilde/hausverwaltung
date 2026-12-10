import { describe, it, expect } from "vitest";
import { passwordVersion, sessionCheck, type SessionUserRow } from "./session-check";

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

  it("passwordVersion ist stabil und je Hash verschieden", () => {
    expect(passwordVersion("a")).toBe(passwordVersion("a"));
    expect(passwordVersion("a")).not.toBe(passwordVersion("b"));
    expect(passwordVersion("a")).toHaveLength(16);
  });
});
