import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { invoiceFits, type InvoiceDoc } from "./invoice-match";

// Beispieldaten frei erfunden
const doc = (o: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  id: "d1", name: "rechnung.pdf", propertyId: null, createdAt: new Date("2027-01-10"), invoiceNo: "RG-4711", invoiceDue: 99.9,
  invoiceSeller: "Beispiel Kaminfeger GmbH", invoiceIban: "DE75512108001245126199", invoiceRef: null,
  invoiceDate: new Date("2027-01-08"), invoiceDueDate: new Date("2027-01-22"), invoiceFrom: null, invoiceTo: null, ...o,
});
const pay = (o: Record<string, unknown> = {}) => ({
  amount: 99.9, date: new Date("2027-01-20"), reference: "Kd 1 Danke", counterparty: "Kaminfeger Muster", counterpartyIban: null, direction: "AUSGANG", ...o,
});

describe("Rechnung zum Umsatz", () => {
  it("erkennt die Rechnungsnummer im Verwendungszweck", () => {
    expect(invoiceFits(doc(), pay({ reference: "RG.4711 vom 08.01.", amount: 12 }))).toBe("ref");
  });
  it("Betrag, Zeitraum und Name", () => {
    expect(invoiceFits(doc(), pay())).toBe("amount");
  });
  it("Betrag, Zeitraum und IBAN", () => {
    expect(invoiceFits(doc(), pay({ counterparty: "XY", counterpartyIban: "DE75 5121 0800 1245 1261 99" }))).toBe("amount");
  });
  it("nicht bei anderem Betrag, fremdem Empfänger, Eingang oder weit außerhalb", () => {
    expect(invoiceFits(doc(), pay({ amount: 99.8 }))).toBeNull();
    expect(invoiceFits(doc(), pay({ counterparty: "Andere Firma" }))).toBeNull();
    expect(invoiceFits(doc(), pay({ direction: "EINGANG" }))).toBeNull();
    expect(invoiceFits(doc(), pay({ date: new Date("2027-08-01") }))).toBeNull();
  });
  it("nicht über den Namen, wenn an eine andere IBAN gezahlt wurde", () => {
    expect(invoiceFits(doc(), pay({ counterpartyIban: "DE89370400440532013000" }))).toBeNull();
  });
});
