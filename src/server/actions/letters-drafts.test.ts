import { describe, it, expect, vi, beforeEach } from "vitest";

// Server Actions für Brief-Entwürfe: anlegen (einzeln/Serie) ohne PDF, bearbeiten nur solange
// nicht eingereicht, PDF neu bzw. verworfen, Versandweg nur ohne Entwurf
const db = vi.hoisted(() => ({
  letter: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  person: { findFirst: vi.fn() },
  property: { findFirst: vi.fn() },
}));
const L = vi.hoisted(() => ({
  fillPersonPlaceholders: vi.fn(),
  letterAttachmentDocs: vi.fn(),
  renderLetterPdf: vi.fn(),
  dropLetterPdf: vi.fn(),
  saveLetterPdf: vi.fn(),
  setLetterStatus: vi.fn(),
  serialLetterRecipients: vi.fn(),
}));
const queueLetter = vi.hoisted(() => vi.fn());
const audit = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/rbac", () => ({
  requireWriter: async () => ({ id: "u1", tenantId: "t1", homeTenantId: "t1", role: "ADMIN", superAdmin: false, email: "a@b.de" }),
  requireRole: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "de", getTranslations: async () => (k: string) => k }));
vi.mock("@/server/letters", () => ({ ...L, greetingFromForm: () => ({ auto: false, style: null, custom: null }), withGreeting: (b: string) => b, tenantGreeting: vi.fn(), refreshLetterStatus: vi.fn(), letterProviders: vi.fn(), letterRecipients: vi.fn(), senderLines: () => ({ lines: [], city: "" }), serialLetters: vi.fn() }));
vi.mock("@/server/outbox", () => ({ queueLetter, deliverLetter: vi.fn(), queueEmails: vi.fn() }));
vi.mock("@/server/dunning", () => ({ dunningFor: vi.fn() }));
vi.mock("@/server/wohnungsgeber", () => ({ fileWohnungsgeber: vi.fn(), wohnungsgeberPdf: vi.fn() }));
vi.mock("@/server/statements", () => ({ computeStatement: vi.fn() }));
vi.mock("@/server/statement-pdf", () => ({ statementPdfFor: vi.fn() }));
vi.mock("@/lib/adapters/pingen", () => ({ pingenPing: vi.fn() }));
vi.mock("@/lib/adapters/epost", () => ({ epostPing: vi.fn() }));
vi.mock("@/lib/storage", () => ({ deleteFile: vi.fn() }));
vi.mock("@/lib/date-locale", () => ({ getDateLocale: async () => "de-DE" }));
const { createLetter, bulkLetter, updateLetter } = await import("./letters");

const form = (o: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};
const base = { recipient: "Max Mieter\nWeg 1\n12345 Ort", subject: "Hinweis", body: "<p>Text</p>", place: "Ort", date: "11.12.2026" };

beforeEach(() => {
  vi.clearAllMocks();
  L.fillPersonPlaceholders.mockImplementation(async (_t: string, _p: string | null, subject: string, body: string) => ({ subject, body }));
  L.letterAttachmentDocs.mockImplementation(async (_t: string, ids: string[]) => ids.map((id) => ({ id, storageKey: `${id}.pdf` })));
  db.letter.create.mockResolvedValue({ id: "l1" });
  db.letter.updateMany.mockResolvedValue({ count: 1 });
  queueLetter.mockResolvedValue("queued");
});

describe("createLetter", () => {
  it("Entwurf: Brief mit Ort/Datum gespeichert, kein PDF, kein Versand", async () => {
    const r = await createLetter({}, form({ ...base, draft: "1", provider: "PINGEN" }));
    expect(r).toEqual({ ok: true });
    expect(db.letter.create).toHaveBeenCalledWith({ data: expect.objectContaining({ place: "Ort", letterDate: "11.12.2026", fixedPdf: false, recipient: base.recipient }) });
    expect(L.renderLetterPdf).not.toHaveBeenCalled();
    expect(queueLetter).not.toHaveBeenCalled();
  });

  it("ohne Entwurf: PDF erzeugt und mit Versandweg eingeplant", async () => {
    const r = await createLetter({}, form({ ...base, provider: "PINGEN" }));
    expect(L.renderLetterPdf).toHaveBeenCalledWith("t1", "l1", undefined);
    expect(queueLetter).toHaveBeenCalledWith("t1", "l1", "PINGEN", expect.anything(), expect.objectContaining({ id: "u1" }));
    expect(r).toEqual({ ok: true, notice: "queued" });
  });

  it("unvollständige Anschrift wird abgelehnt, auch als Entwurf", async () => {
    expect(await createLetter({}, form({ ...base, recipient: "Nur Name", draft: "1" }))).toEqual({ error: expect.stringContaining("Anschrift") });
    expect(db.letter.create).not.toHaveBeenCalled();
  });
});

describe("bulkLetter (Serienbrief)", () => {
  it("Entwurf: ein Entwurf je Empfänger ohne PDF, übersprungene als Hinweis", async () => {
    db.property.findFirst.mockResolvedValue({ id: "o1" });
    L.serialLetterRecipients.mockResolvedValue({
      letters: [{ personId: "p1", recipient: ["A", "Weg 1", "12345 Ort"] }, { personId: "p2", recipient: ["B", "Weg 2", "12345 Ort"] }],
      skipped: ["C ohne Anschrift"],
    });
    const r = await bulkLetter({}, form({ propertyId: "o1", audience: "MIETER", subject: "S", body: "<p>T</p>", draft: "1" }));
    expect(db.letter.create).toHaveBeenCalledTimes(2);
    expect(L.renderLetterPdf).not.toHaveBeenCalled();
    expect(queueLetter).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: true, info: expect.stringContaining("C ohne Anschrift") });
  });
});

describe("updateLetter", () => {
  it("Entwurf bearbeiten: Felder und Anlagen ersetzt, veraltetes PDF verworfen, kein Versand", async () => {
    db.letter.findFirst.mockResolvedValue({ status: "ENTWURF", fixedPdf: false, personId: "p1" });
    const r = await updateLetter({}, form({ id: "l1", ...base, subject: "Neu", documentIds: ["d1", "d2"], draft: "1", provider: "PINGEN" }));
    expect(r).toEqual({ ok: true });
    expect(db.letter.updateMany).toHaveBeenCalledWith({
      where: { id: "l1", tenantId: "t1", status: { in: ["ENTWURF", "FEHLER"] }, fixedPdf: false },
      data: { recipient: base.recipient, subject: "Neu", body: base.body, place: "Ort", letterDate: "11.12.2026" },
    });
    expect(db.letter.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { attachments: { set: [{ id: "d1" }, { id: "d2" }] } } });
    expect(L.dropLetterPdf).toHaveBeenCalledWith("t1", "l1");
    expect(L.renderLetterPdf).not.toHaveBeenCalled();
    expect(queueLetter).not.toHaveBeenCalled();
  });

  it("fehlgeschlagener Brief: zurück auf Entwurf, PDF neu, Versand eingeplant", async () => {
    db.letter.findFirst.mockResolvedValue({ status: "FEHLER", fixedPdf: false, personId: null });
    const r = await updateLetter({}, form({ id: "l1", ...base, provider: "EPOST" }));
    expect(L.setLetterStatus).toHaveBeenCalledWith("l1", "ENTWURF", "bearbeitet");
    expect(L.renderLetterPdf).toHaveBeenCalledWith("t1", "l1");
    expect(queueLetter).toHaveBeenCalledWith("t1", "l1", "EPOST", expect.anything(), expect.anything());
    expect(r).toEqual({ ok: true, notice: "queued" });
  });

  it("eingereichte, geplante und Briefe mit festem PDF werden nicht geändert", async () => {
    for (const l of [{ status: "EINGEREICHT", fixedPdf: false }, { status: "GEPLANT", fixedPdf: false }, { status: "ENTWURF", fixedPdf: true }]) {
      db.letter.findFirst.mockResolvedValue({ ...l, personId: null });
      expect(await updateLetter({}, form({ id: "l1", ...base }))).toEqual({ error: expect.stringContaining("nicht mehr bearbeiten") });
    }
    db.letter.findFirst.mockResolvedValue(null);
    expect(await updateLetter({}, form({ id: "fremd", ...base }))).toEqual({ error: "Brief nicht gefunden" });
    expect(db.letter.updateMany).not.toHaveBeenCalled();
  });

  it("parallel eingereicht (updateMany trifft nichts): Fehler, kein PDF", async () => {
    db.letter.findFirst.mockResolvedValue({ status: "ENTWURF", fixedPdf: false, personId: null });
    db.letter.updateMany.mockResolvedValue({ count: 0 });
    expect(await updateLetter({}, form({ id: "l1", ...base }))).toEqual({ error: expect.stringContaining("nicht mehr bearbeiten") });
    expect(L.renderLetterPdf).not.toHaveBeenCalled();
    expect(L.dropLetterPdf).not.toHaveBeenCalled();
  });
});
