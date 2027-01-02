import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserRole } from "@prisma/client";

// Portal-Rollen dürfen keine Mandanten-Exporte ziehen (Personen inkl. IBAN, Mieten, Tickets …).
const session = vi.hoisted(() => ({ role: "MIETER" as UserRole }));
const findMany = vi.hoisted(() => vi.fn(async () => []));

vi.mock("@/auth", () => ({ auth: async () => ({ user: { tenantId: "house", role: session.role } }) }));
vi.mock("@/server/security-alerts", () => ({ trackDownload: vi.fn() }));
vi.mock("@/lib/acting-tenant", () => ({ actingTenantId: async () => "house" }));
vi.mock("@/lib/tenant-currency", () => ({ getTenantCurrency: async () => "EUR" }));
vi.mock("@/lib/prisma", () => ({
  prisma: new Proxy({}, { get: () => ({ findMany }) }),
}));

import { GET as persons } from "./persons/route";
import { GET as tenants } from "./tenants/route";
import { GET as openitems } from "./openitems/route";
import { GET as units } from "./units/route";
import { GET as tickets } from "./tickets/route";
import { GET as properties } from "./properties/route";

const routes = { persons, tenants, openitems, units, tickets, properties };

describe("CSV export access", () => {
  beforeEach(() => findMany.mockClear());

  it.each(Object.entries(routes).flatMap(([name, route]) =>
    (["MIETER", "EIGENTUEMER", "HANDWERKER"] as UserRole[]).map((role) => [name, role, route] as const)))(
    "%s rejects portal role %s before reading data",
    async (_name, role, route) => {
      session.role = role;
      const res = await route();
      expect(res.status).toBe(403);
      expect(findMany).not.toHaveBeenCalled();
    },
  );

  it.each(Object.entries(routes))("%s still exports for management", async (_name, route) => {
    session.role = "VERWALTER";
    const res = await route();
    expect(res.status).toBe(200);
  });
});
