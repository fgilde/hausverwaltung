import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { serialLetters, tenantContact, withGreeting, greetingFromForm } = await import("./letters");

const a = (name: string, ...lines: string[]) => ({ label: name, address: [name, ...lines] });
const book = new Map([
  ["anna", a("Anna Alt", "Hauptstr. 1", "12345 Ort")],
  ["bert", a("Bert Alt", "Hauptstr. 1", "12345 Ort")],
  ["carl", a("Carl Ohneort")],
  ["dora", a("Dora Doppelt", "Weg 2", "54321 Stadt")],
]);

describe("serialLetters (Serienbrief)", () => {
  it("ein Brief je Vertrag, alle Mieter in der Namenszeile", () => {
    const r = serialLetters([["anna", "bert"]], book);
    expect(r.letters).toEqual([{ personId: "anna", personIds: ["anna", "bert"], recipient: ["Anna Alt, Bert Alt", "Hauptstr. 1", "12345 Ort"] }]);
  });

  it("ohne vollständige Anschrift übersprungen und gemeldet", () => {
    const r = serialLetters([["carl"], ["dora"]], book);
    expect(r.skipped).toEqual(["Carl Ohneort"]);
    expect(r.letters.map((l) => l.personId)).toEqual(["dora"]);
  });

  it("eine Person bekommt nur einen Brief (mehrere Einheiten)", () => {
    const r = serialLetters([["dora"], ["dora"], ["unbekannt"]], book);
    expect(r.letters).toHaveLength(1);
  });

  it("zu lange Namenszeile: nur der erste Name", () => {
    const long = new Map([
      ["x", a("Maximiliane Mustermann-Langname", "Str. 1", "12345 Ort")],
      ["y", a("Friedrich-Wilhelm Mustermann-Langname", "Str. 1", "12345 Ort")],
    ]);
    expect(serialLetters([["x", "y"]], long).letters[0].recipient[0]).toBe("Maximiliane Mustermann-Langname");
  });
});

describe("tenantContact (Briefkopf)", () => {
  it("Kontakt-E-Mail des Mandanten vor der SMTP-Absenderadresse", () => {
    expect(tenantContact({ phone: "030 1", email: "info@hv.de", smtpFrom: "noreply@hv.de" })).toEqual(["Tel. 030 1", "info@hv.de"]);
  });

  it("ohne Kontakt-E-Mail die SMTP-Absenderadresse, keine leeren Zeilen", () => {
    expect(tenantContact({ email: null, smtpFrom: "noreply@hv.de" })).toEqual(["noreply@hv.de"]);
    expect(tenantContact({ email: "", smtpFrom: null })).toEqual([]);
    expect(tenantContact(null)).toEqual([]);
  });
});

describe("Begrüßung im Brief (#170)", () => {
  it("als erster Absatz mit Komma, Namen maskiert", () => {
    expect(withGreeting("<p>Text</p>", "Sehr geehrte Frau <b>Alt</b>")).toBe("<p>Sehr geehrte Frau &lt;b&gt;Alt&lt;/b&gt;,</p><p>Text</p>");
    expect(withGreeting("<p>Text</p>", "")).toBe("<p>Text</p>");
  });

  it("Einstellungen aus dem Dialog", () => {
    const fd = new FormData();
    fd.set("autoGreeting", "on");
    fd.set("greetingStyle", "formal");
    expect(greetingFromForm(fd)).toEqual({ auto: true, style: "FORMAL", custom: null });
    expect(greetingFromForm(new FormData())).toEqual({ auto: false, style: null, custom: null });
  });
});
