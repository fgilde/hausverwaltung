import { describe, it, expect } from "vitest";
import { wohnungsgeberDocument } from "./wohnungsgeber";

describe("wohnungsgeberDocument (#27)", () => {
  const doc = wohnungsgeberDocument({
    landlordName: "Hausverwaltung Muster",
    landlordAddress: "Hauptstr. 1, 12345 Berlin",
    tenantNames: ["Max Mustermann", "Erika Mustermann"],
    dwellingAddress: "Beispielweg 5, 12345 Berlin · Whg 3",
    moveInDate: new Date("2026-03-15T00:00:00Z"),
  });

  it("nennt § 19 BMG", () => {
    expect(doc.title).toBe("Wohnungsgeberbestätigung");
    expect(doc.lines.some((l) => l.includes("§ 19"))).toBe(true);
  });

  it("enthält Wohnungsgeber, Wohnung, Mieter und Einzugsdatum", () => {
    const text = doc.lines.join("\n");
    expect(text).toContain("Hausverwaltung Muster");
    expect(text).toContain("Beispielweg 5, 12345 Berlin · Whg 3");
    expect(text).toContain("Max Mustermann");
    expect(text).toContain("Erika Mustermann");
    expect(text).toContain("15.3.2026"); // date() de-Format
  });

  it("ohne Mieter/Datum bleibt robust", () => {
    const d = wohnungsgeberDocument({
      landlordName: "V",
      landlordAddress: "A",
      tenantNames: [],
      dwellingAddress: "W",
      moveInDate: null,
    });
    const text = d.lines.join("\n");
    expect(text).toContain("Einzugsdatum: —");
    expect(text).toContain("Meldepflichtige Person(en):");
  });
});

describe("Wohnungsgeberbestätigung digital (#55)", () => {
  it("Ort/Datum vorausgefüllt, Unterschriftslinie bekannt", () => {
    const d = wohnungsgeberDocument({
      landlordName: "V", landlordAddress: "A", tenantNames: ["M"], dwellingAddress: "W", moveInDate: null,
      place: "Berlin", signedOn: "4.10.2026",
    });
    expect(d.lines).toContain("Berlin, 4.10.2026");
    expect(d.lines[d.signatureLine]).toBe("____________________________");
  });
});

describe("Eigentümer nach § 19 Abs. 3 Nr. 1 BMG (#127)", () => {
  const base = { landlordName: "HV Muster", landlordAddress: "Hauptstr. 1", tenantNames: ["M"], dwellingAddress: "W", moveInDate: null };
  it("nennt den Eigentümer, wenn der Wohnungsgeber nicht Eigentümer ist", () => {
    const text = wohnungsgeberDocument({ ...base, owner: { name: "Erika Eigen", address: "Seeweg 2, 10115 Berlin" } }).lines.join(" | ");
    expect(text).toContain("Eigentümer der Wohnung:");
    expect(text).toContain("Erika Eigen");
    expect(text).toContain("Seeweg 2, 10115 Berlin");
  });
  it("ohne abweichenden Eigentümer keine Eigentümerzeile", () => {
    expect(wohnungsgeberDocument(base).lines.join(" | ")).not.toContain("Eigentümer der Wohnung");
    expect(wohnungsgeberDocument({ ...base, owner: { name: "HV Muster", address: null } }).lines.join(" | ")).not.toContain("Eigentümer der Wohnung");
  });
});
