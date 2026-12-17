import { describe, expect, it } from "vitest";
import { checkRentIncrease, consentDeadlines, lastRentChange, rentAt, rentIncreaseState, rentIncreaseText, requestTooEarly } from "./rent-increase";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe("Mieterhöhung mit Zustimmung (#155)", () => {
  it("Fristen nach § 558b: Überlegungsfrist bis Ende des 2. Monats, Miete ab dem 3. Monat", () => {
    const r = consentDeadlines(d("2026-03-15"));
    expect(iso(r.considerUntil)).toBe("2026-05-31");
    expect(iso(r.effectiveFrom)).toBe("2026-06-01");
    expect(iso(consentDeadlines(d("2026-11-30")).effectiveFrom)).toBe("2027-02-01");
    expect(iso(consentDeadlines(d("2026-12-01")).considerUntil)).toBe("2027-02-28");
  });

  it("letzte Änderung und Miete an einem Tag", () => {
    const steps = [{ effectiveDate: d("2024-01-01"), newRentCold: 600 }, { effectiveDate: d("2025-07-01"), newRentCold: 650 }];
    expect(iso(lastRentChange(d("2020-05-01"), steps, d("2026-06-01")))).toBe("2025-07-01");
    expect(iso(lastRentChange(d("2020-05-01"), [], d("2026-06-01")))).toBe("2020-05-01");
    expect(rentAt(d("2023-06-01"), steps, 550)).toBe(550);
    expect(rentAt(d("2024-06-01"), steps, 550)).toBe(600);
    expect(rentAt(d("2023-06-01"), steps, null)).toBeNull();
  });

  it("Sperrfrist 15 Monate", () => {
    const base = { newRent: 700, currentRent: 650, capBase: null, capPercent: 20 };
    expect(checkRentIncrease({ ...base, effectiveDate: d("2026-09-01"), lastChange: d("2025-07-01") })).toMatch(/Sperrfrist.*2026-10-01/);
    expect(checkRentIncrease({ ...base, effectiveDate: d("2026-10-01"), lastChange: d("2025-07-01") })).toBeNull();
  });

  it("Kappungsgrenze 20 % bzw. 15 %", () => {
    const base = { effectiveDate: d("2027-01-01"), currentRent: 600, lastChange: d("2024-01-01"), capBase: 600 };
    expect(checkRentIncrease({ ...base, newRent: 720, capPercent: 20 })).toBeNull();
    expect(checkRentIncrease({ ...base, newRent: 720.01, capPercent: 20 })).toMatch(/Kappungsgrenze.*720\.00/);
    expect(checkRentIncrease({ ...base, newRent: 700, capPercent: 15 })).toMatch(/690\.00/);
    expect(checkRentIncrease({ ...base, newRent: 590, capPercent: 20 })).toMatch(/höher/);
  });

  it("Verlangen frühestens ein Jahr nach der letzten Erhöhung", () => {
    expect(iso(requestTooEarly(d("2025-07-01"), d("2026-03-01"))!)).toBe("2026-07-01");
    expect(requestTooEarly(d("2025-07-01"), d("2026-07-01"))).toBeNull();
  });

  it("Status: Entwurf, angefragt, keine Antwort nach Fristablauf", () => {
    const now = d("2026-06-10");
    expect(rentIncreaseState("ENTWURF", false, null, now)).toBe("ENTWURF");
    expect(rentIncreaseState("ENTWURF", true, d("2026-05-02"), now)).toBe("ANGEFRAGT");
    expect(rentIncreaseState("ANGEFRAGT", false, d("2026-03-15"), now)).toBe("KEINE_ANTWORT");
    expect(rentIncreaseState("ZUGESTIMMT", true, d("2026-03-15"), now)).toBe("ZUGESTIMMT");
  });
});

describe("rentIncreaseText – Begrüßung (#170)", () => {
  const o = { names: "Erika Mustermann", unit: "Whg 1", property: "Haus A", oldRent: "500 €", newRent: "550 €", reason: "Mietspiegel" };
  it("mit Begrüßung nach Anrede, sonst wie bisher Vor- und Nachname", () => {
    expect(rentIncreaseText({ ...o, greeting: "Guten Tag Frau Mustermann" }).paragraphs[0]).toBe("Guten Tag Frau Mustermann,");
    expect(rentIncreaseText(o).paragraphs[0]).toBe("Guten Tag Erika Mustermann,");
  });
});
