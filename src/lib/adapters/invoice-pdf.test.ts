import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { embeddedInvoiceXml, readInvoice } from "./invoice-pdf";

// erfundene Rechnung im CII-Format mit Zahlungsangaben und Leistungszeitraum
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:cefact" xmlns:ram="urn:ram" xmlns:udt="urn:udt">
  <rsm:ExchangedDocument><ram:ID>RE-900</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">20270105</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Beispiel Energie AG</ram:Name></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>KD 123 RE-900</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE75 5121 0800 1245 1261 99</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">20260101</udt:DateTimeString></ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">20261231</udt:DateTimeString></ram:EndDateTime></ram:BillingSpecifiedPeriod>
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20270120</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:GrandTotalAmount>300.00</ram:GrandTotalAmount><ram:DuePayableAmount>250.00</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

async function zugferdPdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await pdf.attach(Buffer.from(XML, "utf-8"), "factur-x.xml", { mimeType: "text/xml" });
  return Buffer.from(await pdf.save());
}

describe("ZUGFeRD-PDF", () => {
  it("liest die eingebettete XML", async () => {
    expect(await embeddedInvoiceXml(await zugferdPdf())).toContain("RE-900");
  });
  it("übernimmt Zahlungsangaben und Leistungszeitraum", async () => {
    const r = await readInvoice(await zugferdPdf(), "application/pdf", "rechnung.pdf");
    expect(r).toMatchObject({
      eInvoice: true, invoiceNo: "RE-900", invoiceTotal: 300, invoiceDue: 250, invoiceSeller: "Beispiel Energie AG",
      invoiceIban: "DE75512108001245126199", invoiceRef: "KD 123 RE-900", invoiceDebit: false,
    });
    expect(r.invoiceDueDate?.toISOString().slice(0, 10)).toBe("2027-01-20");
    expect(r.invoiceFrom?.toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(r.invoiceTo?.toISOString().slice(0, 10)).toBe("2026-12-31");
  });
  it("normales PDF ohne Rechnung", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const r = await readInvoice(Buffer.from(await pdf.save()), "application/pdf", "brief.pdf");
    expect(r.eInvoice).toBe(false);
    expect(r.invoiceDue).toBeNull();
  });
});
