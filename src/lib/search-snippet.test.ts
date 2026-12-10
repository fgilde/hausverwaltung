import { describe, expect, it } from "vitest";
import { contentSnippet } from "./search-snippet";

describe("Suchausschnitt (#157)", () => {
  it("Ausschnitt um den Treffer, unabhängig von Groß-/Kleinschreibung", () => {
    const text = "Mietvertrag über Wohnraum. " + "x".repeat(100) + " Die Kaution beträgt drei Kaltmieten. " + "y".repeat(100);
    const s = contentSnippet(text, "KAUTION", 10)!;
    expect(s).toContain("Kaution");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
    expect(contentSnippet("Kaution am Anfang", "kaution", 5)).toBe("Kaution am A…");
  });
  it("kein Text oder kein Treffer", () => {
    expect(contentSnippet(null, "a")).toBeNull();
    expect(contentSnippet("abc", "z")).toBeNull();
  });
});
