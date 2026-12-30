import { describe, it, expect } from "vitest";
import { DUNNING_FEE, dunningDocument, dunningLetterBody, nextDunningFrom } from "./dunning";

const base = {
  propertyName: "Haus A",
  unitLabel: "EG Links",
  renterName: "Max Mustermann",
  tenantName: "Verwaltung Muster",
  chargeTypeLabel: "Miete",
  period: new Date("2026-05-01T00:00:00Z"),
  dueDate: new Date("2026-05-03T00:00:00Z"),
  open: 800,
  fee: 5,
};

describe("dunningDocument (#28)", () => {
  it("Stufe 1 = Zahlungserinnerung", () => {
    expect(dunningDocument({ ...base, level: 1 }).title).toBe("Zahlungserinnerung");
  });

  it("Stufe 2 = 2. Mahnung", () => {
    expect(dunningDocument({ ...base, level: 2 }).title).toBe("2. Mahnung");
  });

  it("summiert offenen Betrag + Mahngebühr", () => {
    const text = dunningDocument({ ...base, level: 2 }).lines.join("\n");
    expect(text).toContain("Max Mustermann");
    expect(text).toContain("Haus A · EG Links");
    expect(text).toContain("Mahngebühr");
    // Gesamt 805 €
    expect(text).toContain("805");
  });

  it("ohne Gebühr keine Mahngebühr-Zeile", () => {
    const text = dunningDocument({ ...base, level: 1, fee: 0 }).lines.join("\n");
    expect(text).not.toContain("Mahngebühr");
  });

  it("zeigt Telefon/E-Mail der Verwaltung unter dem Gruß (#76)", () => {
    const lines = dunningDocument({ ...base, level: 1, tenantContact: ["Tel. 030 123", "info@muster.de"] }).lines;
    expect(lines.slice(-3)).toEqual(["Verwaltung Muster", "Tel. 030 123", "info@muster.de"]);
  });

  it("Brieftext für den Postversand (#78)", () => {
    const body = dunningLetterBody({ ...base, level: 2 });
    expect(body.startsWith("Guten Tag Max Mustermann,")).toBe(true);
    // Begrüßung nach Anrede (#170) statt Vor- und Nachname
    expect(dunningLetterBody({ ...base, level: 2, greeting: "Sehr geehrter Herr Mustermann" }).startsWith("Sehr geehrter Herr Mustermann,\n\n")).toBe(true);
    expect(body).toContain("Haus A · EG Links");
    expect(body).toContain("Mahngebühr");
    expect(body).toMatch(/Offener Gesamtbetrag: 805,00\s€/);
    expect(body.endsWith("Verwaltung Muster")).toBe(true);
  });
});

describe("Mahnung als Brief, Gebühren (#128)", () => {
  it("nennt Bankverbindung und Verwendungszweck, wenn ein Konto hinterlegt ist", () => {
    const body = dunningLetterBody({ ...base, level: 2, iban: "DE89 3704 0044 0532 0130 00", holder: "Verwaltung Muster" });
    expect(body).toContain("DE89 3704 0044 0532 0130 00 (Verwaltung Muster)");
    expect(body).toContain("Verwendungszweck: Haus A EG Links Miete 05/2026");
  });
  it("ohne Konto kein Kontosatz", () => {
    expect(dunningLetterBody({ ...base, level: 2 })).not.toContain("Konto");
  });
  it("Mahngebühren als Schadenspauschale niedrig, Zahlungserinnerung kostenlos", () => {
    expect(DUNNING_FEE[1]).toBe(0);
    expect(DUNNING_FEE[2]).toBeLessThanOrEqual(3);
    expect(DUNNING_FEE[3]).toBeLessThanOrEqual(3);
  });
});

describe("nextDunningFrom", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`), now = d("2026-06-20");
  it("nennt den Tag, ab dem die nächste Stufe möglich ist", () => {
    expect(nextDunningFrom(d("2026-06-15"), now)).toEqual(d("2026-06-29"));
    expect(nextDunningFrom(d("2026-06-06"), now)).toBeNull();
    expect(nextDunningFrom(null, now)).toBeNull();
  });
});
