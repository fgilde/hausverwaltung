import { describe, it, expect, vi, beforeEach } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";

// Text eines Dokuments für MCP (#142)
const db = vi.hoisted(() => ({ document: { findFirst: vi.fn() }, tenant: { findUnique: vi.fn(async () => ({ ocrUrl: null })) } }));
const ocr = vi.hoisted(() => ({ ocrEngine: vi.fn(async (): Promise<unknown> => null) }));
vi.mock("@/lib/ocr", () => ocr);
const files = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/storage", () => ({ readFile: async (k: string) => files.get(k)! }));
const { getDocumentText } = await import("./document-text");

async function pdf(pages: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of pages) {
    const page = doc.addPage();
    if (t) page.drawText(t, { x: 50, y: 700, size: 12, font });
  }
  return Buffer.from(await doc.save());
}

beforeEach(() => {
  vi.clearAllMocks();
  files.clear();
});

describe("getDocumentText (#142)", () => {
  it("liefert den Text je Seite, mandanten-gescopt", async () => {
    files.set("k1", await pdf(["Teilungserklaerung Seite eins", "Gemeinschaftsordnung Seite zwei"]));
    db.document.findFirst.mockResolvedValue({ id: "d1", name: "TE.pdf", mime: "application/pdf", storageKey: "k1" });
    const r = await getDocumentText("t1", "d1");
    expect(db.document.findFirst).toHaveBeenCalledWith({ where: { id: "d1", tenantId: "t1" }, select: { id: true, name: true, mime: true, storageKey: true, ocrAt: true } });
    expect(r?.pages).toHaveLength(2);
    expect(r?.pages[0]).toEqual({ page: 1, text: expect.stringContaining("Teilungserklaerung Seite eins") });
    expect(r?.pages[1].text).toContain("Gemeinschaftsordnung");
  });

  it("maxChars begrenzt die Länge", async () => {
    files.set("k1", await pdf(["Teilungserklaerung Seite eins", "Gemeinschaftsordnung"]));
    db.document.findFirst.mockResolvedValue({ id: "d1", name: "TE.pdf", mime: "application/pdf", storageKey: "k1" });
    const r = await getDocumentText("t1", "d1", 10);
    expect(r?.pages.map((p) => p.text).join("")).toHaveLength(10);
    expect(r?.truncated).toBe(true);
  });

  it("Scan ohne Textlayer: leere Seiten und Hinweis", async () => {
    files.set("k2", await pdf(["", ""]));
    db.document.findFirst.mockResolvedValue({ id: "d2", name: "Scan.pdf", mime: "application/pdf", storageKey: "k2" });
    const r = await getDocumentText("t1", "d2");
    expect(r).toMatchObject({ pages: [], totalPages: 2, hint: expect.stringContaining("nicht eingerichtet") });
    // OCR eingerichtet (#148): Hinweis auf ocr_document
    ocr.ocrEngine.mockResolvedValueOnce({ kind: "builtin", version: "14.0.1" });
    expect((await getDocumentText("t1", "d2"))?.hint).toContain("ocr_document");
  });

  it("nach Texterkennung: ocr: true", async () => {
    files.set("k4", await pdf(["Erkannter Text"]));
    db.document.findFirst.mockResolvedValue({ id: "d4", name: "Scan.pdf", mime: "application/pdf", storageKey: "k4", ocrAt: new Date() });
    expect(await getDocumentText("t1", "d4")).toMatchObject({ ocr: true, pages: [{ page: 1, text: expect.stringContaining("Erkannter") }] });
  });

  it("Textdatei als eine Seite, fremdes Dokument = null", async () => {
    files.set("k3", Buffer.from("Hausordnung: Ruhezeiten 22–6 Uhr"));
    db.document.findFirst.mockResolvedValue({ id: "d3", name: "HO.txt", mime: "text/plain", storageKey: "k3" });
    expect((await getDocumentText("t1", "d3"))?.pages).toEqual([{ page: 1, text: "Hausordnung: Ruhezeiten 22–6 Uhr" }]);
    db.document.findFirst.mockResolvedValue(null);
    expect(await getDocumentText("t1", "fremd")).toBeNull();
  });
});
