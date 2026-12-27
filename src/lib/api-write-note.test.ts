import { beforeEach, expect, it, vi } from "vitest";

// Notizen über die API: jede Zuordnung muss zum eigenen Mandanten gehören
const db = { contract: { findFirst: vi.fn() }, lease: { findFirst: vi.fn() }, note: { create: vi.fn() } };
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
const { apiCreate } = await import("./api-write");
const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API" };

beforeEach(() => {
  vi.clearAllMocks();
  db.note.create.mockResolvedValue({ id: "n1" });
});

it("lehnt den Vertrag eines anderen Mandanten ab", async () => {
  db.contract.findFirst.mockResolvedValue(null);
  await expect(apiCreate(p, "note", { title: "A", contractId: "fremd" })).rejects.toThrow(/contractId: nicht gefunden/);
  expect(db.note.create).not.toHaveBeenCalled();
});

it("lehnt den Mietvertrag eines anderen Mandanten ab (#249)", async () => {
  db.lease.findFirst.mockResolvedValue(null);
  await expect(apiCreate(p, "note", { title: "A", leaseId: "fremd" })).rejects.toThrow(/leaseId: nicht gefunden/);
  expect(db.note.create).not.toHaveBeenCalled();
});
