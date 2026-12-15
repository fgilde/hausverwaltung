import { describe, it, expect, vi, beforeEach } from "vitest";

const doc = { name: "Teilungserklärung", mime: "application/pdf", category: "TEILUNGSERKLAERUNG", storageKey: "alt.pdf" };
const prisma = {
  document: {
    findFirst: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) => (where.tenantId === "t1" && where.id === "d1" ? doc : null)),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "d1", name: data.name, mime: data.mime, size: data.size })),
    count: vi.fn(async () => 0),
  },
  inboundEmailAttachment: { count: vi.fn(async () => 0) },
};
const storage = { saveFile: vi.fn(async () => "neu.pdf"), deleteFile: vi.fn(async () => {}), readFile: vi.fn(async () => Buffer.from("x")) };
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/lib/storage", () => storage);
const { replaceDocumentFile, documentFile } = await import("./document-file");

beforeEach(() => vi.clearAllMocks());

describe("replaceDocumentFile (#148)", () => {
  it("ersetzt nur die Datei, löscht die alte und behält id und Namen", async () => {
    const r = await replaceDocumentFile("t1", "d1", Buffer.from("%PDF-ocr"));
    expect(r).toEqual({ id: "d1", name: "Teilungserklärung", mime: "application/pdf", size: 8 });
    const data = prisma.document.update.mock.calls[0][0].data;
    expect(data.storageKey).toBe("neu.pdf");
    expect(data).not.toHaveProperty("category");
    expect(data).not.toHaveProperty("propertyId");
    expect(storage.deleteFile).toHaveBeenCalledWith("alt.pdf");
  });

  it("Datei eines übernommenen Mail-Anhangs bleibt für den Anhang erhalten", async () => {
    prisma.inboundEmailAttachment.count.mockResolvedValueOnce(1);
    await replaceDocumentFile("t1", "d1", Buffer.from("%PDF-ocr"));
    expect(storage.deleteFile).not.toHaveBeenCalled();
    expect(prisma.document.update.mock.calls[0][0].data.ocrAt).toBeNull();
  });

  it("Datei bleibt, solange ein weiteres Dokument (mehrfach zugeordnet) sie nutzt", async () => {
    prisma.document.count.mockResolvedValueOnce(1);
    await replaceDocumentFile("t1", "d1", Buffer.from("%PDF-ocr"));
    expect(prisma.document.count).toHaveBeenCalledWith({ where: { storageKey: "alt.pdf" } });
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });

  it("anderer Mandant: null, nichts gespeichert", async () => {
    expect(await replaceDocumentFile("t2", "d1", Buffer.from("x"))).toBeNull();
    expect(storage.saveFile).not.toHaveBeenCalled();
  });

  it("leerer Inhalt ist ein Fehler", async () => {
    await expect(replaceDocumentFile("t1", "d1", Buffer.alloc(0))).rejects.toThrow(/Leer/);
  });

  it("Download-Name bekommt die Endung aus dem Storage-Key", async () => {
    expect((await documentFile("t1", "d1"))?.filename).toBe("Teilungserklärung.pdf");
    expect(await documentFile("t2", "d1")).toBeNull();
  });
});
