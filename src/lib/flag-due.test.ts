import { describe, expect, it } from "vitest";
import { parseDue, shiftDue, todayIso } from "./flag-due";

describe("Wiedervorlage", () => {
  it("verschiebt ab dem gesetzten Tag, auch über Jahres- und Zeitumstellung", () => {
    expect(shiftDue("2026-12-30", 7, "2026-12-23")).toBe("2027-01-06");
    expect(shiftDue("2027-03-27", 1, "2026-12-23")).toBe("2027-03-28");
    expect(shiftDue("2027-03-28", 1, "2026-12-23")).toBe("2027-03-29");
  });
  it("zählt ohne, mit ungültigem oder abgelaufenem Datum ab heute", () => {
    expect(shiftDue("", 7, "2026-12-23")).toBe("2026-12-30");
    expect(shiftDue("2026-12-01", 1, "2026-12-23")).toBe("2026-12-24");
    expect(shiftDue("2026-02-31", 1, "2026-12-23")).toBe("2026-12-24");
  });
  it("prüft Eingaben", () => {
    expect(parseDue("2026-02-31")).toBeNull();
    expect(parseDue("")).toBeNull();
    expect(parseDue("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });
  it("nimmt den örtlichen Tag", () => expect(todayIso(new Date(2026, 11, 23, 0, 30))).toBe("2026-12-23"));
});
