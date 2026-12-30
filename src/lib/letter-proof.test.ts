import { describe, expect, it } from "vitest";
import { isRegistered, needsProof, proofDeadline, proofReminder, proofType, trackingUrl } from "./letter-proof";

const day = (s: string) => new Date(`${s}T10:00:00Z`);
const letter = { status: "VERSENDET" as const, provider: "PINGEN", options: { product: "registered", test: false }, sentAt: day("2026-03-01"), deliveredAt: null as Date | null, proofId: null as string | null };

describe("Auslieferungsbeleg", () => {
  it("Einschreiben bei Pingen und E-POST", () => {
    expect(isRegistered({ product: "registered" })).toBe(true);
    expect(isRegistered({ registered: "Einwurf Einschreiben" })).toBe(true);
    expect(isRegistered({ product: "cheap", registered: null })).toBe(false);
    expect(isRegistered(null)).toBe(false);
  });

  it("nur eingereichte echte Einschreiben brauchen einen Beleg", () => {
    expect(needsProof(letter)).toBe(true);
    expect(needsProof({ ...letter, options: { product: "registered", test: true } })).toBe(false);
    expect(needsProof({ ...letter, status: "ENTWURF" })).toBe(false);
    expect(needsProof({ ...letter, status: "FEHLER" })).toBe(false);
    expect(needsProof({ ...letter, options: null })).toBe(false);
  });

  it("erinnert 3 Tage nach der Zustellung, sonst 10 Tage nach dem Versand", () => {
    expect(proofReminder(letter, day("2026-03-10"))).toBeNull();
    expect(proofReminder(letter, day("2026-03-11"))).toEqual(day("2026-03-11"));
    const delivered = { ...letter, status: "ZUGESTELLT" as const, deliveredAt: day("2026-03-03") };
    expect(proofReminder(delivered, day("2026-03-05"))).toBeNull();
    expect(proofReminder(delivered, day("2026-03-07"))).toEqual(day("2026-03-06"));
  });

  it("nicht mit Beleg und nicht nach 15 Monaten", () => {
    expect(proofReminder({ ...letter, proofId: "d1" }, day("2026-04-01"))).toBeNull();
    expect(proofDeadline(letter.sentAt)).toEqual(day("2027-06-01"));
    expect(proofReminder(letter, day("2027-06-02"))).toBeNull();
  });

  it("Dateiart am Inhalt, Sendungsverfolgung ohne Leerzeichen", () => {
    expect(proofType(Buffer.from("%PDF-1.7"))?.ext).toBe(".pdf");
    expect(proofType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))?.mime).toBe("image/png");
    expect(proofType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe("image/jpeg");
    expect(proofType(Buffer.from("<html>"))).toBeNull();
    expect(trackingUrl("RR 1234 5678 5DE")).toBe("https://www.deutschepost.de/de/s/sendungsverfolgung.html?piececode=RR123456785DE");
  });
});
