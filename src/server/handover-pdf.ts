import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import { zebra } from "@/server/letter-pdf";
import type { ProtocolKey, ProtocolRoom } from "@/lib/tenant-change";

// Übergabeprotokoll (Issue 06) als PDF: Kopf, Zählerstände, Schlüssel, Räume, Maßnahmen, Unterschriften.

const FONTS = path.join(process.cwd(), "src/assets/fonts");
const mm = (v: number) => v * 2.834645669;
const RATING: Record<string, string> = {
  NEU: "neu",
  GUT: "gut",
  GEBRAUCHT: "gebrauchsüblich",
  MANGEL: "Mangel",
  "": "–",
};

export type HandoverPdfInput = {
  kind: "AUSZUG" | "EINZUG";
  date: string; // formatiert
  manager: string; // Verwaltung
  property: string; // Objekt und Anschrift
  unit: string;
  renters: string;
  participants: string;
  newAddress: string;
  meters: { label: string; value: string }[];
  keys: ProtocolKey[];
  rooms: ProtocolRoom[];
  measures: string;
  signTenant: Buffer | null;
  signLandlord: Buffer | null;
};

export function handoverPdf(p: HandoverPdfInput): Promise<Buffer> {
  const title =
    p.kind === "AUSZUG"
      ? "Übergabeprotokoll Auszug"
      : "Übergabeprotokoll Einzug";
  const doc = new PDFDocument({
    size: "A4",
    margins: { top: mm(18), bottom: mm(20), left: mm(20), right: mm(20) },
    font: path.join(FONTS, "LiberationSans-Regular.ttf"),
    info: { Title: title, Author: p.manager, Creator: "HaVeWa" },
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
    doc
      .moveDown(0.8)
      .font("B")
      .fontSize(11)
      .text(s, X, doc.y, { width: W })
      .moveDown(0.3)
      .font("R")
      .fontSize(9.5);
  };
  /** Einfache Tabelle mit festen Spaltenbreiten (mm), Zeilenumbruch in Zellen. */
  const table = (cols: number[], head: string[], rows: string[][]) => {
    const draw = (cells: string[], bold: boolean, row = 0) => {
      doc.font(bold ? "B" : "R").fontSize(9);
      const h =
        Math.max(
          ...cells.map((c, i) =>
            doc.heightOfString(c || " ", { width: mm(cols[i]) - 4 }),
          ),
        ) + 4;
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const y = doc.y;
      zebra(doc, row, X, y, W, h);
      let x = X;
      cells.forEach((c, i) => {
        doc.text(c || " ", x + 2, y + 2, { width: mm(cols[i]) - 4 });
        x += mm(cols[i]);
      });
      doc
        .moveTo(X, y + h)
        .lineTo(X + W, y + h)
        .lineWidth(0.3)
        .strokeColor("#999")
        .stroke()
        .strokeColor("black");
      doc.y = y + h;
      doc.x = X;
    };
    draw(head, true);
    rows.forEach((r, i) => draw(r, false, i));
  };

  doc.font("B").fontSize(16).text(title, X, mm(18), { width: W });
  doc.font("R").fontSize(10).moveDown(0.5);
  const info: [string, string][] = [
    ["Objekt", p.property],
    ["Wohnung", p.unit],
    [
      p.kind === "AUSZUG" ? "Ausziehende Mieter" : "Einziehende Mieter",
      p.renters,
    ],
    ["Übergabe am", p.date],
    ["Anwesend", p.participants || "–"],
    ...(p.kind === "AUSZUG"
      ? ([["Neue Anschrift", p.newAddress || "–"]] as [string, string][])
      : []),
  ];
  for (const [k, v] of info) {
    const y = doc.y;
    doc.font("B").text(k, X, y, { width: mm(45) });
    doc.font("R").text(v, X + mm(45), y, { width: W - mm(45) });
    doc.moveDown(0.2);
  }

  heading("Zählerstände");
  if (p.meters.length)
    table(
      [110, 60],
      ["Zähler", "Stand"],
      p.meters.map((m) => [m.label, m.value || "nicht abgelesen"]),
    );
  else doc.text("Keine Zähler an der Wohnung erfasst.", X, doc.y, { width: W });

  heading("Schlüssel");
  if (p.keys.length)
    table(
      [70, 40, 30, 30],
      [
        "Art",
        "Nummer",
        p.kind === "AUSZUG" ? "Ausgegeben" : "Übergeben",
        p.kind === "AUSZUG" ? "Zurück" : "",
      ],
      p.keys.map((k) => [
        k.kind,
        k.number,
        String(k.count),
        p.kind === "AUSZUG"
          ? k.returned != null
            ? String(k.returned)
            : "–"
          : "",
      ]),
    );
  else doc.text("Keine Schlüssel erfasst.", X, doc.y, { width: W });

  heading("Zustand der Räume");
  for (const r of p.rooms) {
    if (doc.y > mm(250)) doc.addPage();
    doc
      .font("B")
      .fontSize(10)
      .text(r.name, X, doc.y + 4, { width: W })
      .moveDown(0.2);
    table(
      [45, 35, 90],
      ["Bauteil", "Zustand", "Bemerkung"],
      r.items.map((i) => [i.part, RATING[i.rating] ?? i.rating, i.note]),
    );
  }

  heading("Vereinbarte Maßnahmen");
  doc.text(p.measures || "Keine.", X, doc.y, { width: W });

  if (doc.y > mm(230)) doc.addPage();
  doc.moveDown(2);
  const y = doc.y;
  const sig = (img: Buffer | null, x: number, label: string) => {
    if (img) doc.image(img, x, y, { fit: [mm(75), mm(25)] });
    doc
      .moveTo(x, y + mm(27))
      .lineTo(x + mm(75), y + mm(27))
      .lineWidth(0.5)
      .stroke();
    doc
      .font("R")
      .fontSize(9)
      .text(label, x, y + mm(28), { width: mm(75) });
  };
  sig(p.signTenant, X, "Mieter");
  sig(p.signLandlord, X + mm(95), `Vermieter bzw. Verwaltung (${p.manager})`);

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc
      .font("R")
      .fontSize(8)
      .text(`${title} · ${p.unit} · Seite ${i + 1} von ${count}`, X, mm(285), {
        width: W,
        align: "right",
      });
  }
  doc.end();
  return done;
}
