import "server-only";
import { mm, openReport, REPORT_LEFT as X, REPORT_WIDTH as W } from "@/server/report-pdf";

// Wohnungsakte als PDF: Stammdaten, Ausstattung, Wirtschaftlichkeit, Maßnahmen, Zahlungen, Dokumente, Titelbild.

export type UnitDossierPdfInput = {
  title: string;
  manager: string;
  facts: [string, string][];
  features: string[];
  economics: [string, string][];
  measures: { head: string[]; rows: string[][] };
  /** je Mietvertrag eine Tabelle, letzte Zeile = Summe */
  payments: { heading: string; head: string[]; rows: string[][] }[];
  documents: { head: string[]; rows: string[][] };
  cover: Buffer | null;
  headings: { features: string; economics: string; measures: string; documents: string };
  page: (n: number, of: number) => string;
};

const FIVE = [{ w: 22 }, { w: 62 }, { w: 30 }, { w: 34 }, { w: 22, align: "right" as const }];
export const PAYMENT_COLS = [{ w: 22 }, { w: 48 }, { w: 24, align: "right" as const }, { w: 52 }, { w: 24, align: "right" as const }];

export function unitDossierPdf(p: UnitDossierPdfInput): Promise<Buffer> {
  const { doc, heading, pairs, table, finish } = openReport(p);
  if (p.cover) {
    try {
      const y = doc.y;
      doc.image(p.cover, X, y, { fit: [W, mm(80)] });
      doc.y = y + mm(82);
    } catch {
      // Bildformat, das pdfkit nicht kennt (nur JPEG/PNG): ohne Titelbild weiter
    }
  }
  pairs(p.facts);
  if (p.features.length) {
    heading(p.headings.features);
    for (const f of p.features) doc.text(`– ${f}`, X, doc.y, { width: W });
  }
  heading(p.headings.economics);
  pairs(p.economics);
  if (p.measures.rows.length) {
    heading(p.headings.measures);
    table(FIVE, p.measures.head, p.measures.rows);
  }
  for (const l of p.payments) {
    heading(l.heading);
    table(PAYMENT_COLS, l.head, l.rows, true);
  }
  if (p.documents.rows.length) {
    heading(p.headings.documents);
    table([{ w: 100 }, { w: 50 }, { w: 20 }], p.documents.head, p.documents.rows);
  }
  return finish();
}
