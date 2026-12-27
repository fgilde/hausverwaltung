import { describe, it, expect } from "vitest";
import { arrears, DUNNING_FEE, dunningDocument, dunningLetterBody, lastNotice } from "./dunning";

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

describe("Mahnung je Mieter", () => {
  const now = new Date("2026-06-20T12:00:00Z");
  const d = (x: string) => new Date(`${x}T00:00:00Z`);
  const charge = (dueDate: string, paid = 0, dunnings: { level: number; date: Date; fee: number }[] = []) => ({ amount: 500, paid, dueDate: d(dueDate), dunnings });

  it("zählt nur Überfälliges, ältestes zuerst", () => {
    const a = arrears([charge("2026-06-03"), charge("2026-05-03", 200), charge("2026-04-03", 500), charge("2026-07-03")], now)!;
    expect(a.items.map((i) => i.open)).toEqual([300, 500]);
    expect(a).toMatchObject({ sum: 800, since: d("2026-05-03"), days: 48, level: 0, nextLevel: 1, wait: 0, last: null });
    expect(arrears([charge("2026-07-03"), charge("2026-04-03", 500)], now)).toBeNull();
  });

  it("nächste Stufe erst nach 14 Tagen, höchstens 3", () => {
    const at = (date: string, level: number) => arrears([charge("2026-05-03", 0, [{ level, date: d(date), fee: 0 }])], now)!;
    expect(at("2026-06-15", 1)).toMatchObject({ wait: 9, nextLevel: 2 });
    expect(at("2026-06-01", 3)).toMatchObject({ wait: 0, nextLevel: 3 });
  });

  it("letztes Schreiben: nur dessen Posten, Gebühr einmal", () => {
    const x = d("2026-06-10");
    const a = arrears([charge("2026-04-03", 0, [{ level: 1, date: d("2026-05-01"), fee: 0 }, { level: 2, date: x, fee: 2.5 }]), charge("2026-05-03", 0, [{ level: 2, date: x, fee: 0 }]), charge("2026-06-13")], now)!;
    expect(lastNotice(a.items, a.last)).toMatchObject({ level: 2, fee: 2.5, items: [{ dueDate: d("2026-04-03") }, { dueDate: d("2026-05-03") }] });
  });

  it("ein Schreiben listet alle Posten", () => {
    const item = (month: string) => ({ chargeTypeLabel: "Miete", period: d(`2026-${month}-01`), dueDate: d(`2026-${month}-03`), open: 800 });
    const input = { ...base, level: 2, open: 1600, fee: 2.5, iban: "DE89 3704 0044 0532 0130 00", items: [item("04"), item("05")] };
    const body = dunningLetterBody(input);
    expect(body).toContain("sind bei uns folgende Beträge offen");
    expect(body.match(/Miete · /g)).toHaveLength(2);
    expect(body).toMatch(/Offener Gesamtbetrag: 1\.602,50\s€/);
    expect(body).toContain("Verwendungszweck: Haus A EG Links.");
    expect(dunningDocument(input).lines.filter((l) => l.startsWith("Miete"))).toHaveLength(2);
  });
});
