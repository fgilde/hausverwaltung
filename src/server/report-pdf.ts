import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import { zebra } from "@/server/letter-pdf";

// Schlichte PDF-Liste ohne Briefkopf (Wohnungsakte, Zählerstände): Titel, Angaben, Tabellen, Seitenzahlen.

const FONTS = path.join(process.cwd(), "src/assets/fonts");
export const mm = (v: number) => v * 2.834645669;
export const REPORT_WIDTH = mm(170);
export const REPORT_LEFT = mm(20);

export type ReportCol = { w: number; align?: "left" | "right" };

export function openReport(p: { title: string; manager: string; page: (n: number, of: number) => string; landscape?: boolean }) {
  const W = p.landscape ? mm(257) : REPORT_WIDTH;
  const H = p.landscape ? 210 : 297;
  const X = REPORT_LEFT;
  const doc = new PDFDocument({
    size: "A4",
    layout: p.landscape ? "landscape" : "portrait",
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

  const heading = (s: string) => {
    if (doc.y > mm(H - 47)) doc.addPage();
    doc.moveDown(0.8).font("B").fontSize(11).text(s, X, doc.y, { width: W }).moveDown(0.3).font("R").fontSize(9.5);
  };
  const pairs = (rows: [string, string][]) => {
    for (const [k, v] of rows) {
      if (doc.y > mm(H - 27)) doc.addPage();
      const y = doc.y;
      doc.font("B").fontSize(9.5).text(k, X, y, { width: mm(55) });
      const yk = doc.y;
      doc.font("R").text(v || "–", X + mm(55), y, { width: W - mm(55) });
      doc.y = Math.max(doc.y, yk);
      doc.moveDown(0.15);
    }
  };
  /** Tabelle (Spalten in mm, zusammen width); auf jeder Folgeseite steht der Kopf wieder. total = letzte Zeile fett. */
  const table = (cols: ReportCol[], head: string[], rows: string[][], total = false) => {
    // Abstand, wenn eine linksbündige Spalte auf eine rechtsbündige folgt
    const gap = (i: number) => (i > 0 && cols[i - 1].align === "right" && cols[i].align !== "right" ? mm(4) : 0);
    const width = (i: number) => mm(cols[i].w) - 4 - gap(i);
    const draw = (cells: string[], bold: boolean, row = 0) => {
      const font = () => doc.font(bold ? "B" : "R").fontSize(9);
      font();
      const h = Math.max(...cells.map((c, i) => doc.heightOfString(c || " ", { width: width(i) }))) + 4;
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        if (cells !== head) draw(head, true);
        font();
      }
      const y = doc.y;
      zebra(doc, row, X, y, W, h);
      let x = X;
      cells.forEach((c, i) => {
        doc.text(c || " ", x + 2 + gap(i), y + 2, { width: width(i), align: cols[i].align ?? "left" });
        x += mm(cols[i].w);
      });
      doc.moveTo(X, y + h).lineTo(X + W, y + h).lineWidth(0.3).strokeColor("#999").stroke().strokeColor("black");
      doc.y = y + h;
      doc.x = X;
    };
    draw(head, true);
    rows.forEach((r, i) => (total && i === rows.length - 1 ? draw(r, true) : draw(r, false, i)));
  };

  doc.font("B").fontSize(16).text(p.title, X, mm(18), { width: W });
  doc.font("R").fontSize(10).moveDown(0.5);

  const finish = () => {
    const { start, count } = doc.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.font("R").fontSize(8).text(`${p.title} · ${p.page(i + 1, count)}`, X, mm(H - 12), { width: W, align: "right" });
    }
    doc.end();
    return done;
  };
  return { doc, width: W / mm(1), heading, pairs, table, finish };
}
