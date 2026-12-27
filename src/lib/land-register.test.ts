import { describe, it, expect } from "vitest";
import { acquisitionSchema, landParcelSchema, landRegisterEntrySchema } from "./schemas";

// Beispieldaten frei erfunden
describe("Grundbuch-Formulare", () => {
  it("Eintrag: Betrag mit Komma, Währung, Datum; leere Felder löschen", () => {
    const r = landRegisterEntrySchema.parse({
      propertyId: "p1", section: "ABT3", entryNo: "4", kind: "Briefgrundschuld", beneficiary: "Beispielbank", amount: "50.000,00", currency: "DM",
      registeredAt: "1990-05-02", deletedAt: "", note: "",
    });
    expect(r).toMatchObject({ amount: 50000, currency: "DM", deletedAt: null, note: null, entryNo: "4" });
    expect(r.registeredAt).toEqual(new Date("1990-05-02"));
  });
  it("Eintrag: Art ist Pflicht, Abteilung nur II oder III, Währung Standard EUR", () => {
    expect(landRegisterEntrySchema.safeParse({ propertyId: "p1", section: "ABT3", kind: "" }).success).toBe(false);
    expect(landRegisterEntrySchema.safeParse({ propertyId: "p1", section: "ABT1", kind: "X" }).success).toBe(false);
    expect(landRegisterEntrySchema.parse({ propertyId: "p1", section: "ABT2", kind: "Wegerecht" }).currency).toBe("EUR");
  });
  it("Flurstück: Fläche als Zahl, leer = null", () => {
    expect(landParcelSchema.parse({ propertyId: "p1", gemarkung: "Musterdorf", area: "512,5" }).area).toBe(512.5);
    expect(landParcelSchema.parse({ propertyId: "p1", area: "" }).area).toBeNull();
    expect(landParcelSchema.safeParse({ propertyId: "p1", area: "abc" }).success).toBe(false);
  });
  it("Flurstück: Bodenrichtwert mit Stichtag und Zone, leer = null", () => {
    const r = landParcelSchema.parse({ propertyId: "p1", landValue: "1.150", landValueDate: "2025-01-01", landValueZone: "4711" });
    expect(r).toMatchObject({ landValue: 1150, landValueZone: "4711" });
    expect(r.landValueDate).toEqual(new Date("2025-01-01"));
    expect(landParcelSchema.parse({ propertyId: "p1", landValue: "", landValueDate: "", landValueZone: "" })).toMatchObject({ landValue: null, landValueDate: null, landValueZone: null });
  });
  it("Tausenderpunkte: 75.000 und 1.250.000; 53.9 bleibt Dezimalzahl", () => {
    const amt = (amount: string) => landRegisterEntrySchema.parse({ propertyId: "p1", section: "ABT3", kind: "G", amount }).amount;
    expect(amt("75.000")).toBe(75000);
    expect(amt("1.250.000")).toBe(1250000);
    expect(amt("53.9")).toBe(53.9);
    expect(amt("75.000,50")).toBe(75000.5);
  });
  it("Erwerb: Art leer = keine Angabe, Daten", () => {
    const r = acquisitionSchema.parse({ propertyId: "p1", type: "", deedNo: "123/2020", possessionDate: "2020-12-31" });
    expect(r.type).toBeNull();
    expect(r.possessionDate).toEqual(new Date("2020-12-31"));
    expect(acquisitionSchema.parse({ propertyId: "p1", type: "KAUF" }).type).toBe("KAUF");
    expect(acquisitionSchema.safeParse({ propertyId: "p1", type: "MIETE" }).success).toBe(false);
  });
});
