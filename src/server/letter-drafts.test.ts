import { describe, it, expect, vi, beforeEach } from "vitest";

// Brief-Entwürfe: PDF erst beim Erstellen bzw. Versand, beim Bearbeiten ersetzt
const db = vi.hoisted(() => ({
  letter: { findFirst: vi.fn(), update: vi.fn() },
  document: { create: vi.fn(), delete: vi.fn() },
  tenant: { findUnique: vi.fn() },
}));
const storage = vi.hoisted(() => ({ saveFile: vi.fn(), deleteFile: vi.fn(), readFile: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/storage", () => storage);
// Datei kann an mehreren Dokumenten hängen: gelöscht wird über deleteDocumentStorage
vi.mock("@/lib/document-file", () => ({ deleteDocumentStorage: storage.deleteFile }));
vi.mock("@/server/letter-pdf", () => ({ letterPdf: vi.fn(async () => Buffer.from("%PDF-test")), MAX_RECIPIENT_LINES: 6 }));
const { dropLetterPdf, ensureLetterPdf, renderLetterPdf } = await import("./letters");

const base = {
  id: "l1", tenantId: "t1", personId: "p1", recipient: "Max Mieter\nWeg 1\n12345 Ort", subject: "Hinweis",
  body: "<p>Text</p>", place: "Ort", letterDate: "11.12.2026", fixedPdf: false, documentId: null as string | null,
  document: null as { id: string; storageKey: string; propertyId: string | null } | null,
};

beforeEach(() => {
  vi.clearAllMocks();
  db.tenant.findUnique.mockResolvedValue({ name: "HV", address: "Weg 9, 12345 Ort", phone: null, smtpFrom: null, letterFooter: null });
  db.document.create.mockResolvedValue({ id: "d-neu" });
  db.document.delete.mockResolvedValue({});
  storage.saveFile.mockResolvedValue("key-neu");
  storage.deleteFile.mockResolvedValue(undefined);
});

describe("ensureLetterPdf", () => {
  it("Entwurf ohne PDF bekommt eins und wird verknüpft", async () => {
    db.letter.findFirst.mockResolvedValue({ ...base });
    await ensureLetterPdf("t1", "l1");
    expect(db.document.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tenantId: "t1", personId: "p1", category: "BRIEF", storageKey: "key-neu", name: "Brief Hinweis.pdf" }),
    });
    expect(db.letter.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { documentId: "d-neu" } });
  });

  it("vorhandenes oder festes PDF bleibt unangetastet", async () => {
    db.letter.findFirst.mockResolvedValue({ ...base, documentId: "d-alt" });
    await ensureLetterPdf("t1", "l1");
    db.letter.findFirst.mockResolvedValue({ ...base, fixedPdf: true });
    await ensureLetterPdf("t1", "l1");
    expect(db.document.create).not.toHaveBeenCalled();
  });
});

describe("renderLetterPdf / dropLetterPdf", () => {
  it("neues PDF ersetzt das alte (Dokument und Datei gelöscht, Objekt übernommen)", async () => {
    db.letter.findFirst.mockResolvedValue({ ...base, documentId: "d-alt", document: { id: "d-alt", storageKey: "key-alt", propertyId: "o1" } });
    await renderLetterPdf("t1", "l1");
    expect(db.document.create).toHaveBeenCalledWith({ data: expect.objectContaining({ propertyId: "o1" }) });
    expect(db.document.delete).toHaveBeenCalledWith({ where: { id: "d-alt" } });
    expect(storage.deleteFile).toHaveBeenCalledWith("key-alt");
  });

  it("festes PDF (Abrechnung per Post) wird nicht aus dem Text neu erzeugt", async () => {
    db.letter.findFirst.mockResolvedValue({ ...base, fixedPdf: true });
    await expect(renderLetterPdf("t1", "l1")).rejects.toThrow();
  });

  it("Entwurf speichern entfernt ein veraltetes PDF", async () => {
    db.letter.findFirst.mockResolvedValue({ ...base, documentId: "d-alt", document: { id: "d-alt", storageKey: "key-alt", propertyId: null } });
    await dropLetterPdf("t1", "l1");
    expect(db.letter.update).toHaveBeenCalledWith({ where: { id: "l1" }, data: { documentId: null } });
    expect(db.document.delete).toHaveBeenCalledWith({ where: { id: "d-alt" } });
    expect(storage.deleteFile).toHaveBeenCalledWith("key-alt");
  });
});
