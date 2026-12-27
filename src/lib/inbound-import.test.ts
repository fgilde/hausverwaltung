import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/storage", () => ({ readFile: vi.fn() }));
vi.mock("@/lib/ocr", () => ({ queueOcr: vi.fn() }));
import { senderMatches } from "./inbound-import";

describe("Regel je Absender", () => {
  it("Domain mit und ohne @, auch Subdomains", () => {
    expect(senderMatches("@beispiel.de", "rechnung@beispiel.de")).toBe(true);
    expect(senderMatches("beispiel.de", "noreply@mail.beispiel.de")).toBe(true);
    expect(senderMatches("@beispiel.de", "a@nichtbeispiel.de")).toBe(false);
  });
  it("genaue Adresse", () => {
    expect(senderMatches("Rechnung@Beispiel.de", "rechnung@beispiel.de")).toBe(true);
    expect(senderMatches("rechnung@beispiel.de", "info@beispiel.de")).toBe(false);
  });
});
