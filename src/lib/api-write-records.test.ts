import { describe, it, expect, vi, beforeEach } from "vitest";

// Schreibschicht REST/MCP: Zahlungen zuordnen/aufteilen (#131), Sollstellung ändern (#132),
// Festanteile (#133), Untergemeinschaften (#134), Zähler/Ablesungen ändern (#139)
const db = vi.hoisted(() => {
  const m = () => ({ delete: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(), count: vi.fn(), createMany: vi.fn() });
  const d = {
    payment: m(), charge: m(), document: m(), costEntry: m(), costUnitShare: m(), unit: m(), property: m(), subcommunity: m(),
    meter: m(), meterReading: m(), costAccount: m(), expenseRule: m(), expenseRulePart: m(), costBooking: { ...m(), aggregate: vi.fn() }, note: m(), template: m(),
    $transaction: vi.fn(),
  };
  d.$transaction.mockImplementation(async (arg: unknown) => (typeof arg === "function" ? arg(d) : Promise.all(arg as Promise<unknown>[])));
  return d;
});
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [], assignableRoles: () => [], canDeleteUser: () => false }));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn(), saveFile: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUsers: vi.fn(), notifyByEmail: vi.fn() }));
vi.mock("@/server/outbox", () => ({ deliverEmail: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (k: string) => k }));
vi.mock("server-only", () => ({}));
const { apiCreate, apiUpdate, apiDelete, listEntities } = await import("./api-write");
const { runOperation } = await import("./api-ops");

const p = { userId: "u1", tenantId: "t1", role: "ADMIN" as const, name: "API Bot" };

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of Object.values(db)) if (typeof m === "object") for (const f of Object.values(m)) (f as ReturnType<typeof vi.fn>).mockReset?.();
  db.$transaction.mockImplementation(async (arg: unknown) => (typeof arg === "function" ? arg(db) : Promise.all(arg as Promise<unknown>[])));
});

describe("HTML aus der API bereinigen (Stored XSS)", () => {
  const evil = `<p onclick="x()">Hallo</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">l</a>`;

  it("Notiz anlegen und ändern: Skripte, Handler und javascript:-Links fliegen raus", async () => {
    db.note.create.mockResolvedValue({ id: "n1" });
    await apiCreate(p, "note", { title: "T", body: evil });
    const body = db.note.create.mock.calls[0][0].data.body as string;
    expect(body).toContain("Hallo");
    expect(body).not.toMatch(/script|onclick|onerror|javascript:|<img/i);

    db.note.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "note", "n1", { body: evil });
    expect(db.note.updateMany.mock.calls[0][0].data.body).not.toMatch(/script|onclick|onerror|javascript:|<img/i);
  });

  it("Vorlage ebenso; Teil-Update ohne body lässt body unberührt", async () => {
    db.template.create.mockResolvedValue({ id: "v1" });
    await apiCreate(p, "template", { category: "ANSCHREIBEN", name: "V", body: evil });
    expect(db.template.create.mock.calls[0][0].data.body).not.toMatch(/script|onclick|onerror|javascript:|<img/i);
    db.template.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "template", "v1", { name: "Neu" });
    expect(db.template.updateMany.mock.calls[0][0].data).toEqual({ name: "Neu" });
  });
});

describe("list_entities (#139)", () => {
  it("meldet Anlegen und Ändern getrennt", () => {
    const e = Object.fromEntries(listEntities().map((x) => [x.entity, x]));
    expect(e.meter).toMatchObject({ creatable: true, updatable: true });
    expect(e.reading).toMatchObject({ creatable: true, updatable: true });
    expect(e.charge).toMatchObject({ updatable: true, writable: true });
    expect(e.subcommunity).toMatchObject({ creatable: true, updatable: true });
  });
});

describe("Zähler und Ablesungen ändern (#139)", () => {
  it("Zählernummer und Ablesung ändern, mandanten-gescopt", async () => {
    db.meter.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "meter", "m1", { serialNo: "NEU-1" });
    expect(db.meter.updateMany).toHaveBeenCalledWith({ where: { id: "m1", tenantId: "t1" }, data: { serialNo: "NEU-1" } });
    db.meterReading.updateMany.mockResolvedValue({ count: 1 });
    db.meterReading.findFirst.mockResolvedValueOnce({ id: "r1", meterId: "m1", value: 100, date: new Date("2025-12-31") }).mockResolvedValue(null);
    await apiUpdate(p, "reading", "r1", { value: 123.5, date: "2025-12-30" });
    expect(db.meterReading.updateMany).toHaveBeenCalledWith({ where: { id: "r1", tenantId: "t1" }, data: { value: 123.5, date: new Date("2025-12-30") } });
  });
});

describe("Sollstellung ändern (#132)", () => {
  it("ändert Zeitraum und Betrag, Vertrag bleibt, mit Audit", async () => {
    db.charge.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "charge", "c1", { period: "2025-01-01", amount: 650, leaseId: "fremd" });
    expect(db.charge.updateMany).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { period: new Date("2025-01-01"), amount: 650 } });
    expect(audit).toHaveBeenCalledWith(expect.anything(), "UPDATE", "Charge", "c1", expect.stringContaining("period"));
  });
});

describe("Zahlung zuordnen und aufteilen (#131)", () => {
  const pay = { id: "p1", direction: "EINGANG", amount: 900, splitFromId: null, accountId: "a1", date: new Date("2026-12-01"), reference: "Miete", counterparty: null, counterpartyIban: null };

  it("ordnet zu, löst und setzt die Notiz", async () => {
    db.payment.findFirst.mockResolvedValue(pay);
    db.charge.findFirst.mockResolvedValue({ id: "c1" });
    db.payment.update.mockResolvedValue(pay);
    await apiUpdate(p, "payment", "p1", { chargeId: "c1", note: "korrigiert" });
    expect(db.charge.findFirst).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1" }, select: { id: true } });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { chargeId: "c1", note: "korrigiert" } });
    await apiUpdate(p, "payment", "p1", { chargeId: null });
    expect(db.payment.update).toHaveBeenLastCalledWith({ where: { id: "p1" }, data: { chargeId: null } });
  });

  it("lehnt fremde Sollstellung, Ausgänge und Betragsänderung ab", async () => {
    db.payment.findFirst.mockResolvedValue(pay);
    db.charge.findFirst.mockResolvedValue(null);
    await expect(apiUpdate(p, "payment", "p1", { chargeId: "fremd" })).rejects.toThrow(/Sollstellung nicht gefunden/);
    db.payment.findFirst.mockResolvedValue({ ...pay, direction: "AUSGANG" });
    db.charge.findFirst.mockResolvedValue({ id: "c1" });
    await expect(apiUpdate(p, "payment", "p1", { chargeId: "c1" })).rejects.toThrow(/Eingänge/);
    await expect(apiUpdate(p, "payment", "p1", { amount: 1 })).rejects.toThrow(/amount/);
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it("split_payment: Teilbetrag an eine zweite Sollstellung", async () => {
    db.payment.findFirst.mockResolvedValue(pay);
    db.charge.findFirst.mockResolvedValue({ id: "c2" });
    db.payment.update.mockResolvedValue(pay);
    db.payment.create.mockResolvedValue({ id: "p2" });
    expect(await runOperation(p, "split_payment", { id: "p1", amount: 100, chargeId: "c2" })).toEqual({ id: "p1", splitId: "p2" });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { amount: { decrement: 100 } } });
    expect(db.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t1", chargeId: "c2", amount: 100, splitFromId: "p1" }), select: { id: true } });
    await expect(runOperation(p, "split_payment", { id: "p1", amount: 900, chargeId: "c2" })).rejects.toThrow(/kleiner/);
  });

  it("assign_payment: eine Buchung auf Kaltmiete und NK verteilen (#106)", async () => {
    db.payment.findFirst
      .mockResolvedValueOnce({ id: "p1", splitFromId: null })
      .mockResolvedValueOnce({ ...pay, id: "p1", amount: 800, chargeId: null, accountId: "a1", date: new Date("2026-11-03"), reference: "VS 1203", counterparty: null, counterpartyIban: null, splits: [] });
    db.charge.count.mockResolvedValue(2);
    db.payment.update.mockResolvedValue({});
    db.payment.create.mockResolvedValue({ id: "p2" });
    expect(await runOperation(p, "assign_payment", { id: "p1", allocations: [{ chargeId: "c1", amount: 650 }, { chargeId: "c2", amount: 150 }] }))
      .toEqual({ id: "p1", paymentIds: ["p1", "p2"] });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { chargeId: "c1", amount: 650 } });
    expect(db.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ chargeId: "c2", amount: 150, splitFromId: "p1" }), select: { id: true } });
    expect(db.payment.deleteMany).not.toHaveBeenCalled();
  });

  it("assignToCharge: Buchung 800 an Sollstellung mit 650 offen wird aufgeteilt (#106)", async () => {
    const { assignToCharge } = await import("./payment-edit");
    db.payment.findFirst.mockResolvedValue({ ...pay, amount: 800 });
    db.charge.findFirst.mockResolvedValue({ id: "c1", amount: 650, payments: [] });
    db.payment.update.mockResolvedValue({});
    db.payment.create.mockResolvedValue({ id: "p2" });
    expect(await assignToCharge("t1", "p1", "c1")).toEqual({ restId: "p2" });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { chargeId: "c1", amount: 650 } });
    expect(db.payment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ chargeId: null, amount: 150, splitFromId: "p1" }), select: { id: true } });
  });

  it("assignToCharge: passender Betrag ohne Aufteilung, bezahlte Sollstellung abgelehnt", async () => {
    const { assignToCharge } = await import("./payment-edit");
    db.payment.findFirst.mockResolvedValue({ ...pay, amount: 650 });
    db.charge.findFirst.mockResolvedValueOnce({ id: "c1", amount: 650, payments: [] });
    db.payment.update.mockResolvedValue({});
    expect(await assignToCharge("t1", "p1", "c1")).toEqual({});
    expect(db.payment.create).not.toHaveBeenCalled();
    db.charge.findFirst.mockResolvedValueOnce({ id: "c1", amount: 650, payments: [{ id: "px", amount: 650 }] });
    expect(await assignToCharge("t1", "p1", "c1")).toEqual({ error: expect.stringMatching(/bezahlt/) });
  });

  it("assign_payment: Summe über dem Betrag wird abgelehnt", async () => {
    db.payment.findFirst
      .mockResolvedValueOnce({ id: "p1", splitFromId: null })
      .mockResolvedValueOnce({ ...pay, id: "p1", amount: 800, splits: [] });
    await expect(runOperation(p, "assign_payment", { id: "p1", allocations: [{ chargeId: "c1", amount: 900 }] })).rejects.toThrow(/übersteigen/);
    expect(db.payment.update).not.toHaveBeenCalled();
  });
});

describe("Teilbetrag löschen (#131)", () => {
  it("gibt den Betrag an die ursprüngliche Zahlung zurück", async () => {
    db.payment.findFirst.mockResolvedValue({ id: "p2", amount: 100, splitFromId: "p1" });
    expect(await apiDelete(p, "payment", "p2")).toEqual({ id: "p2", deleted: 1 });
    expect(db.payment.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { amount: { increment: 100 } } });
    expect(db.payment.delete).toHaveBeenCalledWith({ where: { id: "p2" } });
  });
});

describe("Festanteile je Einheit (#133)", () => {
  const cost = { propertyId: "prop1", year: 2026, type: "GRUNDSTEUER", amount: 300, method: "CUSTOM", umlagefaehig: true };

  it("legt CUSTOM mit unitShares an", async () => {
    db.property.findFirst.mockResolvedValue({ id: "prop1" });
    db.unit.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    db.costEntry.create.mockResolvedValue({ id: "k1" });
    expect(await apiCreate(p, "cost", { ...cost, unitShares: [{ unitId: "u1", value: 1 }] })).toEqual({ id: "k1" });
    expect(db.unit.findMany).toHaveBeenCalledWith({ where: { tenantId: "t1", building: { propertyId: "prop1" } }, select: { id: true } });
    expect(db.costEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t1", method: "CUSTOM", unitShares: { create: [{ unitId: "u1", value: 1 }] } }) });
  });

  it("lehnt fremde Einheit und CUSTOM ohne Anteile ab", async () => {
    db.property.findFirst.mockResolvedValue({ id: "prop1" });
    db.unit.findMany.mockResolvedValue([{ id: "u1" }]);
    await expect(apiCreate(p, "cost", { ...cost, unitShares: [{ unitId: "fremd", value: 1 }] })).rejects.toThrow(/fremd/);
    await expect(apiCreate(p, "cost", cost)).rejects.toThrow(/mindestens eine Einheit/);
    expect(db.costEntry.create).not.toHaveBeenCalled();
  });

  it("Update ersetzt die Anteile, ohne unitShares bleibt alles wie bisher", async () => {
    db.costEntry.findFirst.mockResolvedValue({ id: "k1", propertyId: "prop1", method: "CUSTOM" });
    db.costEntry.updateMany.mockResolvedValue({ count: 1 });
    db.unit.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    await apiUpdate(p, "cost", "k1", { unitShares: [{ unitId: "u2", value: 50 }] });
    expect(db.costUnitShare.deleteMany).toHaveBeenCalledWith({ where: { costEntryId: "k1" } });
    expect(db.costUnitShare.createMany).toHaveBeenCalledWith({ data: [{ unitId: "u2", value: 50, costEntryId: "k1" }] });
    vi.clearAllMocks();
    db.costEntry.findFirst.mockResolvedValue({ id: "k1", propertyId: "prop1", method: "AREA" });
    db.costEntry.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "cost", "k1", { amount: 310 });
    expect(db.costUnitShare.deleteMany).not.toHaveBeenCalled();
  });
});

describe("Untergemeinschaften (#134)", () => {
  it("anlegen nur an einem WEG-Objekt des Mandanten", async () => {
    db.property.findFirst.mockResolvedValue({ id: "prop1" });
    db.subcommunity.create.mockResolvedValue({ id: "s1" });
    expect(await apiCreate(p, "subcommunity", { propertyId: "prop1", name: "Haus A" })).toEqual({ id: "s1" });
    expect(db.property.findFirst).toHaveBeenLastCalledWith({ where: { id: "prop1", tenantId: "t1", management: "WEG" }, select: { id: true } });
    db.property.findFirst.mockResolvedValue(null);
    await expect(apiCreate(p, "subcommunity", { propertyId: "miet", name: "X" })).rejects.toThrow(/WEG/);
  });

  it("assign_subcommunity_units ersetzt die Zuordnung und lehnt fremde Einheiten ab", async () => {
    db.subcommunity.findFirst.mockResolvedValue({ id: "s1", propertyId: "prop1" });
    db.unit.count.mockResolvedValue(2);
    db.unit.updateMany.mockResolvedValue({ count: 1 });
    expect(await runOperation(p, "assign_subcommunity_units", { id: "s1", unitIds: ["u1", "u2"] })).toEqual({ id: "s1", unitIds: ["u1", "u2"] });
    expect(db.unit.updateMany).toHaveBeenCalledWith({ where: { tenantId: "t1", building: { propertyId: "prop1" }, subcommunityId: "s1", id: { notIn: ["u1", "u2"] } }, data: { subcommunityId: null } });
    db.unit.count.mockResolvedValue(1);
    await expect(runOperation(p, "assign_subcommunity_units", { id: "s1", unitIds: ["u1", "fremd"] })).rejects.toThrow(/Einheit/);
  });
});

describe("Zählerwechsel (#141)", () => {
  it("exchange_meter: Endstand + Ausbau am alten, neuer Zähler mit Anfangsstand und Verknüpfung", async () => {
    db.meter.findFirst.mockResolvedValue({ id: "m1", unitId: "u1", type: "WAERME", removedAt: null });
    db.meter.create.mockResolvedValue({ id: "m2" });
    const date = new Date("2026-06-30");
    expect(await runOperation(p, "exchange_meter", { meterId: "m1", date: "2026-06-30", finalValue: 160, serialNo: "NEU-2", initialValue: 0 })).toEqual({ id: "m2", replacesId: "m1" });
    expect(db.meterReading.create).toHaveBeenCalledWith({ data: { tenantId: "t1", meterId: "m1", date, value: 160, reason: "ZAEHLERTAUSCH" } });
    expect(db.meter.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: { removedAt: date } });
    expect(db.meter.create).toHaveBeenCalledWith({
      data: { tenantId: "t1", unitId: "u1", type: "WAERME", serialNo: "NEU-2", installedAt: date, replacesId: "m1", readings: { create: { tenantId: "t1", date, value: 0, reason: "ZAEHLERTAUSCH" } } },
      select: { id: true },
    });
  });

  it("lehnt einen schon ausgebauten oder fremden Zähler ab", async () => {
    db.meter.findFirst.mockResolvedValue({ id: "m1", unitId: "u1", type: "WAERME", removedAt: new Date() });
    await expect(runOperation(p, "exchange_meter", { meterId: "m1", date: "2026-06-30", finalValue: 1, serialNo: "X", initialValue: 0 })).rejects.toThrow(/ausgebaut/);
    db.meter.findFirst.mockResolvedValue(null);
    await expect(runOperation(p, "exchange_meter", { meterId: "fremd", date: "2026-06-30", finalValue: 1, serialNo: "X", initialValue: 0 })).rejects.toThrow(/nicht gefunden/);
    expect(db.meter.create).not.toHaveBeenCalled();
  });
});

describe("Kontenplan über API/MCP (#203)", () => {
  it("cost-account anlegen, doppelte Nummer abgelehnt", async () => {
    db.costAccount.findFirst.mockResolvedValueOnce(null);
    db.costAccount.create.mockResolvedValueOnce({ id: "a1" });
    await expect(apiCreate(p, "cost-account", { number: 4080, name: "Allgemeinstrom", costType: "BELEUCHTUNG" })).resolves.toEqual({ id: "a1" });
    expect(db.costAccount.create).toHaveBeenCalledWith({ data: { number: 4080, name: "Allgemeinstrom", costType: "BELEUCHTUNG", active: true, umlagefaehig: null, method: null, tenantId: "t1" } });
    db.costAccount.findFirst.mockResolvedValueOnce({ id: "a0" });
    await expect(apiCreate(p, "cost-account", { number: 4080, name: "Doppelt", costType: "SONSTIGE" })).rejects.toMatchObject({ status: 409 });
  });

  it("Kostenart des Kontos ändern überträgt sie auf Positionen und Regeln", async () => {
    db.costAccount.updateMany.mockResolvedValueOnce({ count: 1 });
    await apiUpdate(p, "cost-account", "a1", { costType: "SONSTIGE" });
    expect(db.costEntry.updateMany).toHaveBeenCalledWith({ where: { tenantId: "t1", accountId: "a1" }, data: { type: "SONSTIGE" } });
    expect(db.expenseRule.updateMany).toHaveBeenCalledWith({ where: { tenantId: "t1", accountId: "a1" }, data: { costType: "SONSTIGE" } });
  });

  it("Kostenposition auf Konto buchen: Kostenart folgt dem Konto; null löst", async () => {
    db.costAccount.findFirst.mockResolvedValue({ id: "a1", costType: "BELEUCHTUNG" });
    db.costEntry.findFirst.mockResolvedValue({ id: "c1", propertyId: "p1", method: "AREA" });
    db.costEntry.updateMany.mockResolvedValue({ count: 1 });
    await apiUpdate(p, "cost", "c1", { accountId: "a1" });
    expect(db.costEntry.updateMany).toHaveBeenLastCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { accountId: "a1", type: "BELEUCHTUNG" } });
    await apiUpdate(p, "cost", "c1", { accountId: null });
    expect(db.costEntry.updateMany).toHaveBeenLastCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { accountId: null } });
    db.costAccount.findFirst.mockResolvedValueOnce(null);
    await expect(apiUpdate(p, "cost", "c1", { accountId: "fremd" })).rejects.toMatchObject({ status: 400 });
    db.costAccount.findFirst.mockReset();
  });
});

describe("Einzelbuchungen über API/MCP (#204)", () => {
  it("anlegen führt den Betrag der Kostenposition nach; gleiche externalId legt nichts doppelt an", async () => {
    db.costEntry.findFirst.mockResolvedValue({ id: "c1" });
    db.costBooking.findFirst.mockResolvedValueOnce(null);
    db.costBooking.create.mockResolvedValueOnce({ id: "b1" });
    db.costBooking.aggregate.mockResolvedValueOnce({ _count: 2, _sum: { amount: 26 } });
    await expect(apiCreate(p, "cost-booking", { costEntryId: "c1", date: "2025-05-08", amount: 13, text: "Abschlag", externalId: "alt-zeile-7352" })).resolves.toEqual({ id: "b1" });
    expect(db.costEntry.updateMany).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1" }, data: { amount: 26 } });
    db.costBooking.findFirst.mockResolvedValueOnce({ id: "b1" });
    await expect(apiCreate(p, "cost-booking", { costEntryId: "c1", date: "2025-05-08", amount: 13, externalId: "alt-zeile-7352" })).resolves.toEqual({ id: "b1", existing: true });
    expect(db.costBooking.create).toHaveBeenCalledTimes(1);
    db.costEntry.findFirst.mockReset();
  });

  it("fremde Kostenposition und Betrag 0 abgelehnt", async () => {
    db.costEntry.findFirst.mockResolvedValueOnce(null);
    await expect(apiCreate(p, "cost-booking", { costEntryId: "fremd", date: "2025-05-08", amount: 13 })).rejects.toMatchObject({ status: 400 });
    await expect(apiCreate(p, "cost-booking", { costEntryId: "c1", date: "2025-05-08", amount: 0 })).rejects.toMatchObject({ status: 400 });
  });

  it("löschen führt den Betrag nach; ohne verbleibende Buchungen bleibt er", async () => {
    db.costBooking.findFirst.mockResolvedValueOnce({ id: "b1", costEntryId: "c1" });
    db.costBooking.aggregate.mockResolvedValueOnce({ _count: 0, _sum: { amount: null } });
    await expect(apiDelete(p, "cost-booking", "b1")).resolves.toEqual({ id: "b1", deleted: 1 });
    expect(db.costBooking.delete).toHaveBeenCalledWith({ where: { id: "b1" } });
    expect(db.costEntry.updateMany).not.toHaveBeenCalled();
  });
});

describe("Konto-Vorgaben über API (#206)", () => {
  it("Kostenposition mit accountId ohne method/umlagefaehig übernimmt die Vorgaben", async () => {
    db.costAccount.findFirst.mockResolvedValue({ id: "a1", costType: "BELEUCHTUNG", method: "AREA", umlagefaehig: true });
    db.property.findFirst.mockResolvedValue({ id: "p1" });
    db.costEntry.create.mockResolvedValueOnce({ id: "c9" });
    await apiCreate(p, "cost", { propertyId: "p1", year: 2026, amount: 13, accountId: "a1" });
    expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ type: "BELEUCHTUNG", method: "AREA", umlagefaehig: true, accountId: "a1" });
  });

  it("ausdrücklich gesendete Werte gehen vor", async () => {
    db.costAccount.findFirst.mockResolvedValue({ id: "a1", costType: "BELEUCHTUNG", method: "AREA", umlagefaehig: true });
    db.property.findFirst.mockResolvedValue({ id: "p1" });
    db.costEntry.create.mockResolvedValueOnce({ id: "c9" });
    await apiCreate(p, "cost", { propertyId: "p1", year: 2026, amount: 13, accountId: "a1", method: "UNITS", umlagefaehig: false });
    expect(db.costEntry.create.mock.calls[0][0].data).toMatchObject({ method: "UNITS", umlagefaehig: false });
    db.costAccount.findFirst.mockReset();
    db.property.findFirst.mockReset();
  });
});

