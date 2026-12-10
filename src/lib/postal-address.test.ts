import { describe, expect, it } from "vitest";
import { normalizePostalAddress, postalAddressError } from "./postal-address";

const check = (raw: string) => {
  const lines = normalizePostalAddress(raw);
  return { lines, error: postalAddressError(lines) };
};

describe("Postanschrift (#71)", () => {
  it("Inland: normalisiert Leerzeilen, Leerzeichen, D-PLZ und Länderzeile", () => {
    expect(check("  Hauptstr.   1 \n\nD-10115  Berlin\nDeutschland")).toEqual({ lines: ["Hauptstr. 1", "10115 Berlin"], error: null });
  });

  it("Ausland: Land in Großbuchstaben unter PLZ Ort", () => {
    expect(check("Rue de Lyon 5\n75012 Paris\nFrankreich")).toEqual({ lines: ["Rue de Lyon 5", "75012 Paris", "FRANKREICH"], error: null });
  });

  it("lehnt unvollständige oder falsche Anschriften ab", () => {
    expect(check("Hauptstr. 1").error).not.toBeNull(); // keine PLZ-Zeile
    expect(check("Hauptstr. 1\n1011 Berlin").error).not.toBeNull(); // PLZ 4-stellig
    expect(check("Berlin 10115\nHauptstr. 1").error).not.toBeNull(); // Reihenfolge vertauscht
    expect(check("c/o X\nHinterhaus\nHauptstr. 1\n10115 Berlin").error).not.toBeNull(); // zu viele Zeilen
  });
});

describe("Einzeilige Anschrift (#164)", () => {
  it("trennt an Kommas bzw. vor der PLZ", () => {
    expect(check("Musterstraße 1, 12345 Musterort")).toEqual({ lines: ["Musterstraße 1", "12345 Musterort"], error: null });
    expect(check("Musterstraße 1,12345 Musterort, Deutschland").lines).toEqual(["Musterstraße 1", "12345 Musterort"]);
    expect(check("Musterstraße 1 D-12345 Musterort").lines).toEqual(["Musterstraße 1", "12345 Musterort"]);
    expect(check("c/o Meier, Hauptstr. 1, 10115 Berlin").lines).toEqual(["c/o Meier", "Hauptstr. 1", "10115 Berlin"]);
    expect(check("Rue de Lyon 5, 75012 Paris, Frankreich").lines).toEqual(["Rue de Lyon 5", "75012 Paris", "FRANKREICH"]);
  });

  it("mehrzeilige Eingaben bleiben unverändert, unvollständige werden weiter abgelehnt", () => {
    expect(check("Hauptstr. 1, Hinterhaus\n10115 Berlin").lines).toEqual(["Hauptstr. 1, Hinterhaus", "10115 Berlin"]);
    expect(check("Hauptstr. 1").error).not.toBeNull();
    expect(check("Hauptstr. 1, Berlin").error).not.toBeNull();
  });
});
