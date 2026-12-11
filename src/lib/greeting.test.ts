import { describe, it, expect } from "vitest";
import { greeting, parseGreetingStyle, parseSalutation } from "./greeting";

const anna = { firstName: "Anna", lastName: "Alt", salutation: "FRAU" as const };
const bert = { firstName: "Bert", lastName: "Alt", salutation: "HERR" as const };
const carl = { firstName: "Carl", lastName: "Berg", salutation: "HERR" as const };
const kim = { firstName: "Kim", lastName: "Kurz", salutation: null };
const firma = { firstName: "", lastName: "Muster GmbH", salutation: "FIRMA" as const };

describe("greeting", () => {
  it("neutral wie bisher: Guten Tag Vorname Nachname", () => {
    expect(greeting([anna])).toBe("Guten Tag Anna Alt");
    expect(greeting([kim], { style: "NEUTRAL" })).toBe("Guten Tag Kim Kurz");
  });

  it("förmlich nach Anrede, ohne Anrede neutral", () => {
    expect(greeting([anna], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt");
    expect(greeting([bert], { style: "FORMAL" })).toBe("Sehr geehrter Herr Alt");
    expect(greeting([kim], { style: "FORMAL" })).toBe("Guten Tag Kim Kurz");
    expect(greeting([{ ...kim, salutation: "DIVERS" }], { style: "FORMAL" })).toBe("Guten Tag Kim Kurz");
  });

  it("persönlich mit Vornamen", () => {
    expect(greeting([anna], { style: "PERSONAL" })).toBe("Liebe Anna");
    expect(greeting([bert], { style: "PERSONAL" })).toBe("Lieber Bert");
  });

  it("Firma immer „Sehr geehrte Damen und Herren“", () => {
    for (const style of ["NEUTRAL", "FORMAL", "PERSONAL", "CUSTOM"] as const) {
      expect(greeting([firma], { style, custom: "Hallo {vorname}" })).toBe("Sehr geehrte Damen und Herren");
    }
  });

  it("mehrere Mieter: alle begrüßt, gleiche Einleitung zusammengefasst", () => {
    expect(greeting([anna, bert], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt, sehr geehrter Herr Alt");
    expect(greeting([bert, carl], { style: "FORMAL" })).toBe("Sehr geehrter Herr Alt und Herr Berg");
    expect(greeting([anna, bert, kim])).toBe("Guten Tag Anna Alt, Bert Alt und Kim Kurz");
    expect(greeting([anna, bert], { style: "PERSONAL" })).toBe("Liebe Anna, lieber Bert");
    expect(greeting([anna, anna], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt");
    expect(greeting([firma, firma])).toBe("Sehr geehrte Damen und Herren");
  });

  it("eigene Form mit Platzhaltern, Satzzeichen am Ende entfällt", () => {
    expect(greeting([anna], { style: "CUSTOM", custom: "Hallo {anrede} {nachname}," })).toBe("Hallo Frau Alt");
    expect(greeting([kim], { style: "CUSTOM", custom: "Moin { vorname }" })).toBe("Moin Kim");
    expect(greeting([kim], { style: "CUSTOM", custom: "Hallo {anrede} {nachname}" })).toBe("Hallo Kurz");
    expect(greeting([anna, bert], { style: "CUSTOM", custom: "Hallo {vorname}" })).toBe("Hallo Anna, hallo Bert");
    expect(greeting([anna], { style: "CUSTOM", custom: "  " })).toBe("Guten Tag Anna Alt");
  });
});

describe("parseSalutation / parseGreetingStyle", () => {
  it("erkennt deutsche und englische Angaben", () => {
    expect(parseSalutation("Frau")).toBe("FRAU");
    expect(parseSalutation("Mr.")).toBe("HERR");
    expect(parseSalutation("FIRMA")).toBe("FIRMA");
    expect(parseSalutation("divers")).toBe("DIVERS");
    expect(parseSalutation("")).toBeUndefined();
    expect(parseSalutation("Dr.")).toBeUndefined();
  });

  it("unbekannte Form → NEUTRAL", () => {
    expect(parseGreetingStyle("formal")).toBe("FORMAL");
    expect(parseGreetingStyle(null)).toBe("NEUTRAL");
    expect(parseGreetingStyle("x")).toBe("NEUTRAL");
  });
});
