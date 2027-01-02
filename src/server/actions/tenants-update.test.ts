import { describe, it, expect, vi, beforeEach } from "vitest";

// Mandant bearbeiten (Mandantenverwaltung): nur Instanz-Admin, Eingaben geprüft, Audit
// user/tenant.findUnique: requireUser prüft, ob Benutzer und Mandant der Sitzung noch existieren (#187)
const db = vi.hoisted(() => ({ tenant: { updateMany: vi.fn(), findUnique: vi.fn() }, user: { findUnique: vi.fn() } }));
const session = vi.hoisted(() => ({ current: null as null | { user: Record<string, unknown> } }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/auth", () => ({ auth: async () => session.current, signedInSession: async () => session.current }));
vi.mock("@/lib/acting-tenant", () => ({ ACTING_TENANT_COOKIE: "acting", actingTenantId: async (u: { tenantId: string }) => u.tenantId }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("@/lib/accounts", () => ({ ensureDefaultAccounts: vi.fn() }));
const { updateTenant } = await import("./tenants");

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const user = (superAdmin: boolean, role = "ADMIN") => ({ user: { id: "u1", tenantId: "t1", role, superAdmin, name: "A" } });

beforeEach(() => {
  vi.clearAllMocks();
  db.tenant.findUnique.mockResolvedValue({ id: "t1" });
  db.user.findUnique.mockResolvedValue({ id: "u1" });
  db.tenant.updateMany.mockResolvedValue({ count: 1 });
});

describe("updateTenant", () => {
  it("Mandanten-Admin ohne Instanz-Admin wird abgewiesen, nichts gespeichert", async () => {
    session.current = user(false);
    await expect(updateTenant({}, form({ id: "t2", name: "X" }))).rejects.toThrow("NEXT_REDIRECT:/");
    expect(db.tenant.updateMany).not.toHaveBeenCalled();
  });

  it("ohne Anmeldung zum Login, nichts gespeichert", async () => {
    session.current = null;
    await expect(updateTenant({}, form({ id: "t2", name: "X" }))).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(db.tenant.updateMany).not.toHaveBeenCalled();
  });

  it("Instanz-Admin ändert einen anderen Mandanten, mit Audit", async () => {
    session.current = user(true);
    const r = await updateTenant({}, form({ id: "t2", name: " Neu GmbH ", email: "info@neu.de", address: "Weg 1\n12345 Ort", phone: "" }));
    expect(r).toEqual({ ok: true });
    expect(db.tenant.updateMany).toHaveBeenCalledWith({
      where: { id: "t2" },
      data: { name: "Neu GmbH", email: "info@neu.de", address: "Weg 1, 12345 Ort", phone: null },
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ id: "u1" }), "UPDATE", "Tenant", "t2", expect.stringContaining("Neu GmbH"));
  });

  it("ungültige Eingaben und unbekannter Mandant liefern Fehler", async () => {
    session.current = user(true);
    expect(await updateTenant({}, form({ id: "t2", name: "X", email: "kaputt" }))).toEqual({ error: "Ungültige E-Mail-Adresse" });
    expect(db.tenant.updateMany).not.toHaveBeenCalled();
    db.tenant.updateMany.mockResolvedValue({ count: 0 });
    expect(await updateTenant({}, form({ id: "gibts-nicht", name: "X" }))).toEqual({ error: "Mandant nicht gefunden" });
  });
});
