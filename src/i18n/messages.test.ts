import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { routing } from "./routing";
import de from "../../messages/de.json";

// Jede Sprache muss alle Schlüssel des deutschen Katalogs enthalten (und keine
// zusätzlichen), sonst fallen Texte zur Laufzeit auf den Schlüsselnamen zurück.
function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

describe("message catalogs", () => {
  const ref = keys(de).sort();
  for (const locale of routing.locales.filter((l) => l !== "de")) {
    it(`${locale} hat dieselben Schlüssel wie de`, async () => {
      const msgs = (await import(`../../messages/${locale}.json`)).default;
      expect(keys(msgs).sort()).toEqual(ref);
    });
  }
});

// JSON.parse nimmt bei doppelten Schlüsseln still den letzten: der frühere Text wäre verloren
it.each(["de", "en", "pt-BR"])("keine doppelten Schlüssel: %s", (locale) => {
  const text = readFileSync(join(process.cwd(), "messages", `${locale}.json`), "utf8");
  const count = (o: object): number => Object.values(o).reduce((n: number, v) => n + 1 + (v && typeof v === "object" ? count(v) : 0), 0);
  expect(text.match(/(?<=[{,]\s*)"(?:[^"\\]|\\.)+"\s*:/g)?.length).toBe(count(JSON.parse(text)));
});
