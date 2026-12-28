import { describe, expect, it } from "vitest";
import { date, decimal, money, weekdayNames } from "./format";

describe("weekdayNames", () => {
  it("beginnt mit Montag, in der UI-Sprache", () => {
    expect(weekdayNames("de")).toEqual(["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]);
    expect(weekdayNames("en")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(weekdayNames("uk")).toEqual(["пн", "вт", "ср", "чт", "пт", "сб", "нд"]);
  });
});

describe("Ukrainisch", () => {
  it("zeigt Währungszeichen statt ISO-Code", () => {
    expect(money(1234.5, "uk")).toBe("1\u00a0234,50\u00a0€");
    expect(money(1234.5, "uk", "UAH")).toBe("1\u00a0234,50\u00a0₴");
    expect(money(1234.5, "uk", "UAH", true)).toBe("1\u00a0234,50\u00a0UAH");
    expect(money(1234.5, "uk", "CZK")).toBe(money(1234.5, "de", "CZK"));
    expect(money(1234.5, "uk", "CHF")).toBe(money(1234.5, "de", "CHF"));
  });

  it("formatiert Datum und Zahlen nach ukrainischer Schreibweise", () => {
    expect(date("2026-12-31", "uk")).toBe("31.12.2026");
    expect(decimal(1234.5, "uk")).toBe("1\u00a0234,5");
  });
});
