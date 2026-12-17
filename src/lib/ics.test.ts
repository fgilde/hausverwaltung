import { describe, expect, it } from "vitest";
import { buildIcs, icsEscape, icsFold } from "./ics";

describe("ics", () => {
  it("maskiert Sonderzeichen", () => {
    expect(icsEscape("a;b,c\\d\ne")).toBe("a\\;b\\,c\\\\d\\ne");
  });
  it("faltet lange Zeilen nach 75 Byte, ohne Umlaute zu teilen", () => {
    const folded = icsFold("SUMMARY:" + "ä".repeat(60));
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").map((l, i) => (i ? l.slice(1) : l)).join("")).toBe("SUMMARY:" + "ä".repeat(60));
  });
  it("ganztägige Frist und Termin mit Uhrzeit", () => {
    const ics = buildIcs("HaVeWa", [
      { uid: "x@havewa", title: "Vertragsende", start: new Date("2026-09-30T00:00:00Z"), allDay: true },
      { uid: "y@havewa", title: "Besichtigung", start: new Date("2026-05-04T08:30:00Z"), location: "Haus A, EG" },
    ], new Date("2026-01-01T12:00:00Z"));
    expect(ics).toContain("DTSTART;VALUE=DATE:20260930\r\nDTEND;VALUE=DATE:20261001");
    expect(ics).toContain("DTSTART:20260504T083000Z\r\nDTEND:20260504T093000Z");
    expect(ics).toContain("LOCATION:Haus A\\, EG");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
