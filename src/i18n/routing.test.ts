import { describe, it, expect } from "vitest";
import { resolveDefaultLocale } from "./routing";

describe("resolveDefaultLocale", () => {
  it("nimmt eine unterstützte Sprache", () => {
    expect(resolveDefaultLocale("en")).toBe("en");
    expect(resolveDefaultLocale(" pt-BR ")).toBe("pt-BR");
    expect(resolveDefaultLocale("uk")).toBe("uk");
  });

  it("fällt bei leer oder unbekannt auf Deutsch zurück", () => {
    expect(resolveDefaultLocale(undefined)).toBe("de");
    expect(resolveDefaultLocale("")).toBe("de");
    expect(resolveDefaultLocale("cs")).toBe("de");
    expect(resolveDefaultLocale("EN")).toBe("de");
  });
});
