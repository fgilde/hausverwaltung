import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from "pdf-lib";
import { invoiceCurrency, isEInvoice, parseEInvoice, type ParsedInvoice } from "@/lib/adapters/erechnung";

// ZUGFeRD/Factur-X: die Rechnung steckt als XML-Anhang (factur-x.xml, zugferd-invoice.xml,
// xrechnung.xml) im PDF/A-3. Hier die eingebetteten Dateien des PDFs lesen und die XML nehmen.

const XML_NAME = /(factur-x|zugferd|xrechnung|invoice).*\.xml$|\.xml$/i;

/** Eingebettete XML-Rechnung eines PDFs, sonst null. */
export async function embeddedInvoiceXml(pdf: Buffer): Promise<string | null> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return null;
  }
  const names = doc.catalog.lookupMaybe(PDFName.of("Names"), PDFDict);
  const tree = names?.lookupMaybe(PDFName.of("EmbeddedFiles"), PDFDict);
  if (!tree) return null;
  const files: { name: string; spec: PDFDict }[] = [];
  const walk = (node: PDFDict, depth = 0) => {
    if (depth > 8) return;
    const list = node.lookupMaybe(PDFName.of("Names"), PDFArray);
    if (list)
      for (let i = 0; i + 1 < list.size(); i += 2) {
        const key = list.lookup(i);
        const spec = list.lookup(i + 1);
        const name = key instanceof PDFString || key instanceof PDFHexString ? key.decodeText() : "";
        if (spec instanceof PDFDict) files.push({ name, spec });
      }
    const kids = node.lookupMaybe(PDFName.of("Kids"), PDFArray);
    if (kids) for (let i = 0; i < kids.size(); i++) {
      const k = kids.lookup(i);
      if (k instanceof PDFDict) walk(k, depth + 1);
    }
  };
  walk(tree);
  // bevorzugt die Namen laut Standard, sonst die erste XML
  files.sort((a, b) => Number(!/factur-x|zugferd|xrechnung/i.test(a.name)) - Number(!/factur-x|zugferd|xrechnung/i.test(b.name)));
  for (const f of files) {
    const fileName = (() => {
      const uf = f.spec.lookup(PDFName.of("UF")) ?? f.spec.lookup(PDFName.of("F"));
      return uf instanceof PDFString || uf instanceof PDFHexString ? uf.decodeText() : f.name;
    })();
    if (!XML_NAME.test(fileName || f.name)) continue;
    const ef = f.spec.lookupMaybe(PDFName.of("EF"), PDFDict);
    const stream = ef?.lookup(PDFName.of("F")) ?? ef?.lookup(PDFName.of("UF"));
    if (!(stream instanceof PDFRawStream)) continue;
    try {
      return Buffer.from(decodePDFRawStream(stream).decode()).toString("utf-8");
    } catch {
      continue;
    }
  }
  return null;
}

const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(`${s.slice(0, 10)}T00:00:00Z`) : null);

/** Rechnungsdaten einer Datei als Felder für Document (E-Rechnung als XML oder ZUGFeRD-PDF). */
export async function readInvoice(data: Buffer, mime: string, name: string, category?: string) {
  let parsed: ParsedInvoice | null = null;
  if (isEInvoice(mime, name) || category === "ERECHNUNG") parsed = parseEInvoice(data, mime);
  if (!parsed && (mime === "application/pdf" || /\.pdf$/i.test(name))) {
    const xml = await embeddedInvoiceXml(data);
    if (xml) parsed = parseEInvoice(xml);
  }
  const eInvoice = parsed != null || isEInvoice(mime, name) || category === "ERECHNUNG";
  return {
    eInvoice,
    invoiceNo: parsed?.invoiceNumber ?? null,
    invoiceTotal: parsed?.total ?? null,
    invoiceCurrency: invoiceCurrency(parsed),
    invoiceDue: parsed?.payable ?? parsed?.total ?? null,
    invoiceSeller: parsed?.sellerName?.trim() || null,
    invoiceIban: parsed?.iban ?? null,
    invoiceBic: parsed?.bic ?? null,
    invoiceRef: parsed?.paymentRef ?? null,
    invoiceDate: day(parsed?.issueDate),
    invoiceDueDate: day(parsed?.dueDate),
    invoiceFrom: day(parsed?.periodStart),
    invoiceTo: day(parsed?.periodEnd),
    invoiceDebit: parsed?.directDebit ?? false,
  };
}
