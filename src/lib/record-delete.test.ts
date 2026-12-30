import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lease: { findFirst: vi.fn(), delete: vi.fn() }, person: { findFirst: vi.fn(), delete: vi.fn() },
  payment: { count: vi.fn() }, renter: { count: vi.fn() }, owner: { count: vi.fn() }, propertyPartner: { count: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { removeLease, removePerson } from "./record-delete";

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [db.payment, db.renter, db.owner, db.propertyPartner]) m.count.mockResolvedValue(0);
});

it("Mietvertrag mit zugeordneten Zahlungen bleibt, sonst nennt das Protokoll den Umfang", async () => {
  db.lease.findFirst.mockResolvedValue({ unit: { label: "EG", building: { property: { name: "Haus" } } }, renters: [{ person: { firstName: "A", lastName: "B" } }], deposit: { id: "d" }, _count: { charges: 3 } });
  db.payment.count.mockResolvedValue(2);
  expect(await removeLease("t", "l")).toMatchObject({ status: 409 });
  expect(db.lease.delete).not.toHaveBeenCalled();
  db.payment.count.mockResolvedValue(0);
  expect(await removeLease("t", "l")).toEqual({ summary: "Haus · EG (A B), mit 3 Sollstellungen, Kaution" });
});

it("Person mit Mietvertrag bleibt", async () => {
  db.person.findFirst.mockResolvedValue({ firstName: "A", lastName: "B" });
  db.renter.count.mockResolvedValue(1);
  expect(await removePerson("t", "p")).toMatchObject({ status: 409 });
  expect(db.person.delete).not.toHaveBeenCalled();
});
