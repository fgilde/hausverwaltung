import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ readFile: vi.fn() }));
const { extractContent } = await import("./document-index");

describe("Textinhalt für die Suche (#157)", () => {
  it("Textdatei: Leerraum zusammengefasst, NUL/Steuerzeichen entfernt", async () => {
    const t = await extractContent(Buffer.from("Zeile 1\n\n  Zeile\u0000 2\u0007\tEnde"), "text/plain", "a.txt");
    expect(t).toBe("Zeile 1 Zeile 2 Ende");
  });
  it("Bilder und leere Dateien: kein Text", async () => {
    expect(await extractContent(Buffer.from([0xff, 0xd8]), "image/jpeg", "scan.jpg")).toBeNull();
    expect(await extractContent(Buffer.from("  \n "), "text/plain", "leer.txt")).toBeNull();
  });
});
