import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { PDFDocument, StandardFonts } from "pdf-lib";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ readFile: vi.fn() }));
vi.mock("@/lib/document-file", () => ({ replaceDocumentFile: vi.fn() }));
const { runOcr, looksScanned, ocrLanguages, ocrEngine, OcrError } = await import("./ocr");

async function pdf(pages: string[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) doc.addPage().drawText(text, { x: 50, y: 700, size: 12, font });
  return Buffer.from(await doc.save());
}

// Externer OCR-Dienst: merkt sich die Formularfelder und antwortet mit einer PDF bzw. HTML
let fields: [string, string][] = [];
let server: http.Server;
let base = "";
beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const form = await new Request("http://x", { method: "POST", headers: req.headers as HeadersInit, body: req as unknown as BodyInit, duplex: "half" } as RequestInit).formData();
    fields = [...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `file:${v.type}`]);
    if (req.url === "/html") return res.writeHead(200, { "content-type": "text/html" }).end("<html>");
    res.writeHead(200, { "content-type": "application/pdf" }).end("%PDF-1.7 erkannt");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("OCR (#148)", () => {
  it("externer Dienst: Datei + Sprachen, Antwort ist die neue PDF", async () => {
    const out = await runOcr(await pdf([""]), { kind: "url", url: `${base}/ocr` }, "deu+eng");
    expect(out.toString()).toBe("%PDF-1.7 erkannt");
    expect(fields).toEqual([["file", "file:application/pdf"], ["languages", "deu+eng"]]);
  });

  it("Stirling-PDF an der URL erkannt: fileInput, Sprachen einzeln, skip-text", async () => {
    await runOcr(await pdf([""]), { kind: "url", url: `${base}/api/v1/misc/ocr-pdf` }, "deu+eng");
    expect(fields).toEqual([
      ["fileInput", "file:application/pdf"], ["languages", "deu"], ["languages", "eng"], ["ocrType", "skip-text"], ["ocrRenderType", "sandwich"],
    ]);
  });

  it("keine PDF hinein oder heraus: Fehler", async () => {
    await expect(runOcr(Buffer.from("hallo"), { kind: "url", url: `${base}/ocr` }, "deu")).rejects.toThrow(OcrError);
    await expect(runOcr(await pdf([""]), { kind: "url", url: `${base}/html` }, "deu")).rejects.toThrow(/keine PDF/);
  });

  it("gescannt = (fast) kein Text", async () => {
    expect(await looksScanned(await pdf(["", ""]))).toBe(true);
    expect(await looksScanned(await pdf(["Teilungserklärung nach § 8 WEG für das Haus Musterstraße 1"]))).toBe(false);
    expect(await looksScanned(Buffer.from("kein pdf"))).toBe(false);
  });

  it("Sprachen geprüft, eigene URL vor integriertem OCR", async () => {
    expect(ocrLanguages("deu+fra")).toBe("deu+fra");
    expect(ocrLanguages("deu; rm -rf /")).toBe("deu+eng");
    expect(ocrLanguages(null)).toBe("deu+eng");
    expect(await ocrEngine({ ocrUrl: "http://ocr:8080/" })).toEqual({ kind: "url", url: "http://ocr:8080/" });
  });
});
