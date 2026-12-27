import { describe, it, expect } from "vitest";
import { epcPayload, ibanValid, sepaText, toPain001 } from "./transfer";

// Beispieldaten frei erfunden (Test-IBAN aus der Bundesbank-Dokumentation)
const IBAN = "DE75512108001245126199";

describe("Überweisung", () => {
  it("prüft IBANs", () => {
    expect(ibanValid(IBAN)).toBe(true);
    expect(ibanValid("DE75 5121 0800 1245 1261 99")).toBe(true);
    expect(ibanValid("DE76512108001245126199")).toBe(false);
  });

  it("schreibt Umlaute um und entfernt Unzulässiges", () => {
    expect(sepaText("Müller & Söhne GmbH – Straße", 70)).toBe("Mueller Soehne GmbH Strasse");
  });

  it("baut eine Überweisungsdatei je Ausführungsdatum", () => {
    const xml = toPain001(
      [
        { id: "R-1", name: "Musterfirma", iban: IBAN, amount: 12.5, reference: "Rechnung R-1", date: "2027-01-05" },
        { id: "R-2", name: "Beispiel GmbH", iban: IBAN, bic: "BYLADEM1001", amount: 100, reference: "Rechnung R-2", date: "2027-01-05" },
        { id: "R-3", name: "Beispiel GmbH", iban: IBAN, amount: 7.25, reference: "Rechnung R-3", date: "2027-01-20" },
      ],
      { debtorName: "Haus GbR", debtorIban: IBAN, msgId: "HV1", createdAt: "2027-01-01T10:00:00" },
    );
    expect(xml).toContain("pain.001.001.09");
    expect(xml.match(/<PmtInf>/g)).toHaveLength(2);
    expect(xml).toContain("<CtrlSum>119.75</CtrlSum>");
    expect(xml).toContain("<BICFI>BYLADEM1001</BICFI>");
    expect(xml).toContain("<ReqdExctnDt><Dt>2027-01-20</Dt></ReqdExctnDt>");
  });

  it("erzeugt den GiroCode-Inhalt", () => {
    const p = epcPayload({ name: "Musterfirma", iban: IBAN, amount: 12.5, reference: "Rechnung R-1" }).split("\n");
    expect(p.slice(0, 4)).toEqual(["BCD", "002", "1", "SCT"]);
    expect(p[6]).toBe(IBAN);
    expect(p[7]).toBe("EUR12.50");
    expect(p[10]).toBe("Rechnung R-1");
  });
});
