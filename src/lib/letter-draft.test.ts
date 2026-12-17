import { describe, it, expect } from "vitest";
import { letterEditable, letterPdfName } from "./letter-draft";

describe("letterEditable", () => {
  it("Entwurf und fehlgeschlagene Briefe aus Text sind bearbeitbar", () => {
    expect(letterEditable({ status: "ENTWURF", fixedPdf: false })).toBe(true);
    expect(letterEditable({ status: "FEHLER", fixedPdf: false })).toBe(true);
  });

  it("eingereichte, geplante und Briefe mit festem PDF nicht", () => {
    for (const status of ["GEPLANT", "EINGEREICHT", "VERSENDET", "ZUGESTELLT"] as const) {
      expect(letterEditable({ status, fixedPdf: false })).toBe(false);
    }
    expect(letterEditable({ status: "ENTWURF", fixedPdf: true })).toBe(false);
  });
});

describe("letterPdfName", () => {
  it("ersetzt Zeichen, die in Dateinamen nicht erlaubt sind, und kürzt", () => {
    expect(letterPdfName('Mieterhöhung 1/2 "A"')).toBe("Brief Mieterhöhung 1-2 -A-.pdf");
    expect(letterPdfName("x".repeat(100))).toBe(`Brief ${"x".repeat(80)}.pdf`);
  });
});
