import { inflateRawSync } from "node:zlib";
import { XMLParser } from "fast-xml-parser";

// Minimaler .xlsx-Leser für die Datenübernahme: Tabellenblätter als Zeilen aus Text.
// ponytail: keine Zahlenformate. Datumszellen kommen als Excel-Seriennummer an; die Datumsfelder des
// Imports erkennen sie (parseImportDate). Formeln liefern ihren gespeicherten Wert.

const MAX_ENTRY = 64 * 1024 * 1024; // entpackt je Datei im Archiv, gegen Zip-Bomben

/** Dateien eines Zip-Archivs (stored/deflate), Name → Inhalt. */
export function unzip(buf: Buffer): Map<string, Buffer> {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Keine gültige Excel-Datei (.xlsx)");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    // nur was ein Tabellenblatt braucht: Bilder und Einbettungen bleiben gepackt
    if (!/^(xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/worksheets\/[^/]+\.xml)$/.test(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    out.set(name, method === 0 ? data : inflateRawSync(data, { maxOutputLength: MAX_ENTRY }));
  }
  return out;
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  isArray: (name) => ["sheet", "Relationship", "si", "r", "row", "c"].includes(name),
});

type Node = Record<string, unknown>;
const text = (v: unknown): string => (v == null ? "" : typeof v === "object" ? String((v as Node)["#text"] ?? "") : String(v));
// <si><t>…</t></si> oder Rich Text <si><r><t>…</t></r>…</si>
const richText = (si: Node | undefined): string =>
  !si ? "" : si.r ? (si.r as Node[]).map((r) => text(r.t)).join("") : text(si.t);

/** Spaltenindex aus der Zellreferenz ("C7" → 2). */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

export type Sheet = { name: string; rows: string[][] };

export function readXlsx(bytes: ArrayBuffer | Uint8Array): Sheet[] {
  const files = unzip(Buffer.from(bytes as ArrayBuffer));
  const parse = (name: string): Node | null => (files.has(name) ? (xml.parse(files.get(name)!.toString("utf8")) as Node) : null);
  const wb = parse("xl/workbook.xml");
  if (!wb) throw new Error("Keine gültige Excel-Datei (.xlsx)");
  const rels = new Map(
    (((parse("xl/_rels/workbook.xml.rels")?.Relationships as Node)?.Relationship as Node[]) ?? []).map((r) => [String(r["@_Id"]), String(r["@_Target"])]),
  );
  const shared = (((parse("xl/sharedStrings.xml")?.sst as Node)?.si as Node[]) ?? []).map(richText);

  const sheets: Sheet[] = [];
  for (const s of (((wb.workbook as Node)?.sheets as Node)?.sheet as Node[]) ?? []) {
    const target = rels.get(String(s["@_r:id"])) ?? "";
    const doc = parse(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const rows: string[][] = [];
    for (const row of ((((doc?.worksheet as Node)?.sheetData as Node)?.row as Node[]) ?? [])) {
      const cells: string[] = [];
      for (const [i, c] of ((row.c as Node[]) ?? []).entries()) {
        const at = c["@_r"] ? colIndex(String(c["@_r"])) : i;
        const t = c["@_t"];
        const v = t === "s" ? (shared[Number(text(c.v))] ?? "") : t === "inlineStr" ? richText(c.is as Node) : text(c.v);
        cells[at] = v.trim();
      }
      const filled = Array.from(cells, (x) => x ?? "");
      if (filled.some((x) => x !== "")) rows.push(filled);
    }
    if (rows.length) sheets.push({ name: String(s["@_name"] ?? `Tabelle ${sheets.length + 1}`), rows });
  }
  return sheets;
}
