import { describe, it, expect } from "vitest";
import { renderTemplate, extractPlaceholders, templateContext, TEMPLATE_PLACEHOLDERS } from "./template";

describe("renderTemplate", () => {
  it("ersetzt bekannte Platzhalter, toleriert Whitespace", () => {
    const out = renderTemplate("Hallo {{name}}, Objekt {{ objekt }}.", { name: "Erika", objekt: "Lindenstr." });
    expect(out).toBe("Hallo Erika, Objekt Lindenstr..");
  });

  it("lässt unbekannte Platzhalter stehen", () => {
    expect(renderTemplate("X {{fehlt}} Y", {})).toBe("X {{fehlt}} Y");
  });

  it("ersetzt mehrfach", () => {
    expect(renderTemplate("{{a}}-{{a}}", { a: "1" })).toBe("1-1");
  });
});

describe("extractPlaceholders", () => {
  it("liefert deduplizierte Schlüssel", () => {
    expect(extractPlaceholders("{{a}} {{ b }} {{a}}").sort()).toEqual(["a", "b"]);
  });
});

describe("templateContext (#130)", () => {
  const person = { firstName: "Max", lastName: "Muster" };
  it("füllt alle angebotenen Platzhalter aus Person und Vertrag", () => {
    const ctx = templateContext({
      person, date: new Date("2026-12-01T00:00:00Z"),
      lease: { rentCold: 650, unitLabel: "Whg 3", propertyName: "Haus A" },
    });
    for (const k of TEMPLATE_PLACEHOLDERS) expect(ctx[k], k).toBeDefined();
    expect(ctx).toMatchObject({
      "mieter.name": "Max Muster", "mieter.anrede": "Guten Tag Max Muster", "einheit.bezeichnung": "Whg 3",
      "objekt.name": "Haus A", datum: "01.12.2026",
    });
    expect(ctx["vertrag.kaltmiete"].replace(/\u00a0/g, " ")).toBe("650,00 €");
  });
  it("Begrüßung nach Anrede (#170) für Mieter und Eigentümer", () => {
    const ctx = templateContext({ person, greeting: "Sehr geehrter Herr Muster", date: new Date("2026-12-01T00:00:00Z") });
    expect(renderTemplate("{{mieter.anrede}}, | {{eigentuemer.anrede}},", ctx)).toBe("Sehr geehrter Herr Muster, | Sehr geehrter Herr Muster,");
  });
  it("ohne Vertrag bleiben Vertragsplatzhalter offen", () => {
    const ctx = templateContext({ person, date: new Date("2026-12-01T00:00:00Z") });
    expect(renderTemplate("{{mieter.name}} {{vertrag.kaltmiete}}", ctx)).toBe("Max Muster {{vertrag.kaltmiete}}");
  });
});
