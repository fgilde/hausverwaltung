import { describe, it, expect } from "vitest";
import { greeting, missingSalutation, needsSalutation, parseGreetingStyle, parseSalutation } from "./greeting";

const anna = { firstName: "Anna", lastName: "Alt", salutation: "FRAU" as const };
const bert = { firstName: "Bert", lastName: "Alt", salutation: "HERR" as const };
const carl = { firstName: "Carl", lastName: "Berg", salutation: "HERR" as const };
const kim = { firstName: "Kim", lastName: "Kurz", salutation: null };
const familie = { firstName: "Anna und Bert", lastName: "Alt", salutation: "FAMILIE" as const };
const firma = { firstName: "", lastName: "Muster GmbH", salutation: "FIRMA" as const };

describe("greeting", () => {
  it("neutral: mit Anrede ohne Vornamen, ohne Anrede wie bisher Vor- und Nachname", () => {
    expect(greeting([anna])).toBe("Guten Tag Frau Alt");
    expect(greeting([bert], { style: "NEUTRAL" })).toBe("Guten Tag Herr Alt");
    expect(greeting([kim], { style: "NEUTRAL" })).toBe("Guten Tag Kim Kurz");
  });

  it("förmlich nach Anrede, ohne Anrede neutral", () => {
    expect(greeting([anna], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt");
    expect(greeting([bert], { style: "FORMAL" })).toBe("Sehr geehrter Herr Alt");
    expect(greeting([kim], { style: "FORMAL" })).toBe("Guten Tag Kim Kurz");
    expect(greeting([{ ...kim, salutation: "DIVERS" }], { style: "FORMAL" })).toBe("Guten Tag Kim Kurz");
  });

  it("persönlich immer mit Nachnamen, ohne Anrede „Hallo Vorname Nachname“", () => {
    expect(greeting([anna], { style: "PERSONAL" })).toBe("Liebe Frau Alt");
    expect(greeting([bert], { style: "PERSONAL" })).toBe("Lieber Herr Alt");
    expect(greeting([kim], { style: "PERSONAL" })).toBe("Hallo Kim Kurz");
    expect(greeting([{ ...kim, salutation: "DIVERS" }], { style: "PERSONAL" })).toBe("Hallo Kim Kurz");
    expect(greeting([{ ...kim, firstName: "" }], { style: "PERSONAL" })).toBe("Hallo Kurz");
    expect(greeting([anna, kim], { style: "PERSONAL" })).toBe("Liebe Frau Alt, hallo Kim Kurz");
    expect(greeting([bert, carl], { style: "PERSONAL" })).toBe("Lieber Herr Alt und Herr Berg");
  });

  it("Familie nur mit Nachnamen (#386)", () => {
    expect(greeting([familie], { style: "FORMAL" })).toBe("Sehr geehrte Familie Alt");
    expect(greeting([familie])).toBe("Guten Tag Familie Alt");
    expect(greeting([familie], { style: "PERSONAL" })).toBe("Liebe Familie Alt");
    expect(greeting([familie], { style: "CUSTOM", custom: "Hallo {anrede} {nachname}" })).toBe("Hallo Familie Alt");
    expect(missingSalutation([familie], { style: "FORMAL" })).toEqual([]);
  });

  it("Firma immer „Sehr geehrte Damen und Herren“", () => {
    for (const style of ["NEUTRAL", "FORMAL", "PERSONAL", "CUSTOM"] as const) {
      expect(greeting([firma], { style, custom: "Hallo {vorname}" })).toBe("Sehr geehrte Damen und Herren");
    }
  });

  it("mehrere Mieter: alle begrüßt, gleiche Einleitung zusammengefasst", () => {
    expect(greeting([anna, bert], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt, sehr geehrter Herr Alt");
    expect(greeting([bert, carl], { style: "FORMAL" })).toBe("Sehr geehrter Herr Alt und Herr Berg");
    expect(greeting([anna, bert, kim])).toBe("Guten Tag Frau Alt, Herr Alt und Kim Kurz");
    expect(greeting([anna, bert], { style: "PERSONAL" })).toBe("Liebe Frau Alt, lieber Herr Alt");
    expect(greeting([anna, anna], { style: "FORMAL" })).toBe("Sehr geehrte Frau Alt");
    expect(greeting([firma, firma])).toBe("Sehr geehrte Damen und Herren");
  });

  it("eigene Form mit Platzhaltern, Satzzeichen am Ende entfällt", () => {
    expect(greeting([anna], { style: "CUSTOM", custom: "Hallo {anrede} {nachname}," })).toBe("Hallo Frau Alt");
    expect(greeting([kim], { style: "CUSTOM", custom: "Moin { vorname }" })).toBe("Moin Kim");
    expect(greeting([kim], { style: "CUSTOM", custom: "Hallo {anrede} {nachname}" })).toBe("Hallo Kurz");
    expect(greeting([anna, bert], { style: "CUSTOM", custom: "Hallo {vorname}" })).toBe("Hallo Anna, hallo Bert");
    expect(greeting([anna], { style: "CUSTOM", custom: "  " })).toBe("Guten Tag Frau Alt");
  });
});

describe("needsSalutation / missingSalutation", () => {
  it("alle festen Formen brauchen die Anrede, eigene Formen nur mit {anrede}", () => {
    expect(needsSalutation({ style: "NEUTRAL" })).toBe(true);
    expect(needsSalutation({ style: "FORMAL" })).toBe(true);
    expect(needsSalutation({ style: "PERSONAL" })).toBe(true);
    expect(needsSalutation({ style: "CUSTOM", custom: "Hallo { Anrede } {nachname}" })).toBe(true);
    expect(needsSalutation({ style: "CUSTOM", custom: "Moin {vorname}" })).toBe(false);
  });

  it("listet Personen ohne Anrede; divers und Firma gelten als angegeben", () => {
    const all = [anna, kim, firma, { ...kim, firstName: "Lu", salutation: "DIVERS" as const }];
    expect(missingSalutation(all, { style: "PERSONAL" })).toEqual([kim]);
    expect(missingSalutation(all, { style: "NEUTRAL" })).toEqual([kim]);
    expect(missingSalutation(all, { style: "CUSTOM", custom: "Moin {vorname}" })).toEqual([]);
  });
});

describe("parseSalutation / parseGreetingStyle", () => {
  it("erkennt deutsche und englische Angaben", () => {
    expect(parseSalutation("Frau")).toBe("FRAU");
    expect(parseSalutation("Mr.")).toBe("HERR");
    expect(parseSalutation("Fam.")).toBe("FAMILIE");
    expect(parseSalutation("FAMILIE")).toBe("FAMILIE");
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
