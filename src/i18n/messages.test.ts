import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import { routing } from "./routing";
import de from "../../messages/de.json";

// Jede Sprache muss alle Schlüssel des deutschen Katalogs enthalten (und keine
// zusätzlichen), sonst fallen Texte zur Laufzeit auf den Schlüsselnamen zurück.
function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

function texts(obj: object, prefix = ""): [string, string][] {
  return Object.entries(obj).flatMap(([k, v]): [string, string][] =>
    v && typeof v === "object" ? texts(v, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)]],
  );
}

// Namen der ICU-Argumente ({count}, {n, plural, …}); in Apostrophen stehende Klammern und
// Mehrzahl-Zweige aus einem Wort (one {einmal}) sind Text.
const args = (s: string) => [...new Set([...s.replace(/'\{+|\}+'/g, "").matchAll(/(?<!(?:zero|one|two|few|many|other|=\d+) )\{(\w+)(?:\}|,)/g)].map((m) => m[1]))].sort();

describe("message catalogs", () => {
  const ref = keys(de).sort();
  for (const locale of routing.locales.filter((l) => l !== "de")) {
    it(`${locale} hat dieselben Schlüssel wie de`, async () => {
      const msgs = (await import(`../../messages/${locale}.json`)).default;
      expect(keys(msgs).sort()).toEqual(ref);
    });
  }

  for (const locale of routing.locales) {
    it(`${locale}: Platzhalter wie in de, alle Texte lassen sich formatieren`, async () => {
      const messages = (await import(`../../messages/${locale}.json`)).default;
      const german = new Map(texts(de));
      const errors: string[] = [];
      const t = createTranslator({ locale, messages, onError: (e) => errors.push(e.message) }) as unknown as (
        key: string,
        values: Record<string, number>,
      ) => string;
      for (const [key, text] of texts(messages)) {
        expect(args(text), key).toEqual(args(german.get(key)!));
        if (key.includes("A+")) continue;
        for (const n of [0, 1, 2, 5, 21]) t(key, Object.fromEntries(args(text).map((a) => [a, n])));
      }
      expect(errors).toEqual([]);
    });
  }

  it("uk: Mehrzahl mit allen ukrainischen Formen", async () => {
    const messages = (await import("../../messages/uk.json")).default;
    for (const [key, text] of texts(messages).filter(([, v]) => v.includes(", plural,")))
      for (const form of ["one {", "few {", "many {", "other {"]) expect(text, key).toContain(form);
    const t = createTranslator({ locale: "uk", messages });
    expect([1, 2, 5, 11, 21, 22].map((count) => t("leases.persons", { count }))).toEqual([
      "1 особа", "2 особи", "5 осіб", "11 осіб", "21 особа", "22 особи",
    ]);
  });
});
