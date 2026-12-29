import { describe, it, expect, vi, beforeEach } from "vitest";

// Erwerbsnebenkosten: von Hand und aus „Umsätze prüfen“, nie doppelt gebucht
const db = vi.hoisted(() => {
  const m = () => ({ findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), count: vi.fn() });
  const db = {
    acquisitionCost: m(), property: m(), payment: m(), partnerEntry: m(), costEntry: m(), costBooking: m(), $queryRaw: vi.fn(),
    $transaction: vi.fn(async (x: unknown) => (typeof x === "function" ? (x as (tx: unknown) => unknown)(db) : Promise.all(x as unknown[]))),
  };
  return db;
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ requireWriter: async () => ({ id: "u1", tenantId: "t1", role: "ADMIN", name: "Test" }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
const { saveAcquisitionCost, deleteAcquisitionCost } = await import("./yield");
const { reviewAcquisition } = await import("./payment-review");

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};
const pay = { id: "p1", tenantId: "t1", direction: "AUSGANG", amount: 15000, date: new Date("2024-03-01T00:00:00Z"), counterparty: "Finanzamt", reference: "GrESt", chargeId: null, transferAccountId: null };

beforeEach(() => {
  vi.clearAllMocks();
  db.property.findFirst.mockImplementation(async ({ where }: { where: { id: string; tenantId: string } }) => (where.id === "o1" && where.tenantId === "t1" ? { id: "o1" } : null));
  db.payment.findFirst.mockResolvedValue(pay);
  db.payment.count.mockResolvedValue(0);
  db.partnerEntry.count.mockResolvedValue(0);
  db.costEntry.count.mockResolvedValue(0);
  db.costBooking.count.mockResolvedValue(0);
  db.acquisitionCost.count.mockResolvedValue(0);
});

describe("von Hand", () => {
  it("legt einen Posten an; fremdes Objekt und fehlender Betrag abgelehnt", async () => {
    expect(await saveAcquisitionCost({}, form({ propertyId: "o1", kind: "NOTAR", date: "2024-02-10", amount: "4200,50" }))).toEqual({ ok: true });
    expect(db.acquisitionCost.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t1", propertyId: "o1", kind: "NOTAR", amount: 4200.5 }) });
    expect((await saveAcquisitionCost({}, form({ propertyId: "fremd", kind: "NOTAR", date: "2024-02-10", amount: "1" }))).error).toMatch(/Objekt/);
    expect((await saveAcquisitionCost({}, form({ propertyId: "o1", kind: "NOTAR", date: "2024-02-10", amount: "" }))).error).toMatch(/Betrag/);
    expect(db.acquisitionCost.create).toHaveBeenCalledTimes(1);
  });

  it("aus der Bank gebuchter Posten: Betrag und Datum bleiben die der Zahlung", async () => {
    db.acquisitionCost.findFirst.mockResolvedValue({ paymentId: "p1" });
    expect(await saveAcquisitionCost({}, form({ id: "a1", propertyId: "o1", kind: "GRUNDERWERBSTEUER", note: "Bescheid" }))).toEqual({ ok: true });
    expect(db.acquisitionCost.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { propertyId: "o1", kind: "GRUNDERWERBSTEUER", note: "Bescheid" } });
  });

  it("Löschen eines gebuchten Postens öffnet die Zahlung wieder", async () => {
    db.acquisitionCost.findFirst.mockResolvedValue({ id: "a1", paymentId: "p1" });
    await deleteAcquisitionCost(form({ id: "a1" }));
    expect(db.acquisitionCost.delete).toHaveBeenCalledWith({ where: { id: "a1" } });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { reviewedAt: null, skippedAt: null } });
  });
});

describe("Umsätze prüfen", () => {
  it("bucht einen Ausgang als Kaufnebenkosten mit Betrag und Datum der Zahlung", async () => {
    expect(await reviewAcquisition(form({ paymentId: "p1", propertyId: "o1", acqKind: "GRUNDERWERBSTEUER" }))).toEqual({ ok: true });
    expect(db.acquisitionCost.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: "t1", propertyId: "o1", kind: "GRUNDERWERBSTEUER", amount: 15000, date: pay.date, paymentId: "p1" }),
    });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: expect.objectContaining({ reviewedAt: expect.any(Date) }) });
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("Eingang, fremdes Objekt oder schon gebucht: abgelehnt", async () => {
    db.payment.findFirst.mockResolvedValueOnce({ ...pay, direction: "EINGANG" });
    expect(await reviewAcquisition(form({ paymentId: "p1", propertyId: "o1", acqKind: "NOTAR" }))).toMatchObject({ error: expect.stringMatching(/Ausgänge/) });
    expect(await reviewAcquisition(form({ paymentId: "p1", propertyId: "fremd", acqKind: "NOTAR" }))).toMatchObject({ error: expect.stringMatching(/Objekt/) });
    db.costEntry.count.mockResolvedValue(1); // schon als Kostenposition gebucht
    expect(await reviewAcquisition(form({ paymentId: "p1", propertyId: "o1", acqKind: "NOTAR" }))).toMatchObject({ error: expect.stringMatching(/zugeordnet/) });
    expect(db.acquisitionCost.create).not.toHaveBeenCalled();
  });
});
