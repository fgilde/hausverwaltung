import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";

// Wohnungsakte als PDF: Stammdaten, Ausstattung, Wirtschaftlichkeit, Maßnahmen, Dokumente, Titelbild.

const FONTS = path.join(process.cwd(), "src/assets/fonts");
const mm = (v: number) => v * 2.834645669;

export type UnitDossierPdfInput = {
  title: string;
  manager: string;
  facts: [string, string][];
  features: string[];
  economics: [string, string][];
  measures: { head: string[]; rows: string[][] };
  meters: { head: string[]; rows: string[][] };
  documents: { head: string[]; rows: string[][] };
  cover: Buffer | null;
  headings: { features: string; economics: string; measures: string; meters: string; documents: string };
  page: (n: number, of: number) => string;
};

export function unitDossierPdf(p: UnitDossierPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: mm(18), bottom: mm(20), left: mm(20), right: mm(20) },
    font: path.join(FONTS, "LiberationSans-Regular.ttf"),
    info: { Title: p.title, Author: p.manager, Creator: "HaVeWa" },
    bufferPages: true,
  });
  doc.registerFont("R", path.join(FONTS, "LiberationSans-Regular.ttf"));
  doc.registerFont("B", path.join(FONTS, "LiberationSans-Bold.ttf"));
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const W = mm(170);
  const X = mm(20);

  const heading = (s: string) => {
    if (doc.y > mm(255)) doc.addPage();
    doc.moveDown(0.8).font("B").fontSize(11).text(s, X, doc.y, { width: W }).moveDown(0.3).font("R").fontSize(9.5);
  };
  const pairs = (rows: [string, string][]) => {
    for (const [k, v] of rows) {
      if (doc.y > mm(270)) doc.addPage();
      const y = doc.y;
      doc.font("B").fontSize(9.5).text(k, X, y, { width: mm(55) });
      const yk = doc.y;
      doc.font("R").text(v || "–", X + mm(55), y, { width: W - mm(55) });
      doc.y = Math.max(doc.y, yk);
      doc.moveDown(0.15);
    }
  };
  const table = (head: string[], rows: string[][]) => {
    const n = head.length;
    const cols = n === 5 ? [22, 62, 30, 34, 22] : n === 3 ? [100, 50, 20] : Array(n).fill(170 / n);
    const draw = (cells: string[], bold: boolean, right: boolean) => {
      doc.font(bold ? "B" : "R").fontSize(9);
      const h = Math.max(...cells.map((c, i) => doc.heightOfString(c || " ", { width: mm(cols[i]) - 4 }))) + 4;
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const y = doc.y;
      let x = X;
      cells.forEach((c, i) => {
        const last = i === cells.length - 1;
        doc.text(c || " ", x + 2, y + 2, { width: mm(cols[i]) - 4, align: right && last && n === 5 ? "right" : "left" });
        x += mm(cols[i]);
      });
      doc.moveTo(X, y + h).lineTo(X + W, y + h).lineWidth(0.3).strokeColor("#999").stroke().strokeColor("black");
      doc.y = y + h;
      doc.x = X;
    };
    draw(head, true, true);
    rows.forEach((r) => draw(r, false, true));
  };

  doc.font("B").fontSize(16).text(p.title, X, mm(18), { width: W });
  doc.font("R").fontSize(10).moveDown(0.5);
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
    table(p.measures.head, p.measures.rows);
  }
  if (p.meters.rows.length) {
    heading(p.headings.meters);
    table(p.meters.head, p.meters.rows);
  }
  if (p.documents.rows.length) {
    heading(p.headings.documents);
    table(p.documents.head, p.documents.rows);
  }

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font("R").fontSize(8).text(`${p.title} · ${p.page(i + 1, count)}`, X, mm(285), { width: W, align: "right" });
  }
  doc.end();
  return done;
}
