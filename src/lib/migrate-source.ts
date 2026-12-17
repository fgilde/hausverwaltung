import MDBReader from "mdb-reader";
import { decodeCsv, parseCsv } from "@/lib/csv";
import { readXlsx } from "@/lib/xlsx-read";

// Datenübernahme aus anderen Systemen: jede Quelle wird zu Tabellen aus Text (erste Zeile = Spaltennamen).
// CSV/TXT = eine Tabelle, Excel = eine je Blatt, Access-Datenbank (z. B. Domus 1000: HV-DAT.mdb) = eine je Tabelle.

export type SourceTable = { name: string; rows: string[][] };

export const MAX_IMPORT_ROWS = 20_000;

// Zensus 2022 (Gebäude- und Wohnungszählung): Export ohne Kopfzeile, Satzart in der ersten Spalte.
// Diesen Export haben viele Verwaltungsprogramme (u. a. Domus 1000, Immoware24).
const ZENSUS_BUILDING = ["SATZART", "GEB_ID_Q", "AGS", "GEM_NAME", "PLZ", "GEM_NAME_POST", "OT", "STR", "HNR", "HNR_BIS", "HNR_ZUS", "HNR_ZUS_BIS", "OBJ_GEB_LAGE_BEZ", "GEB_ART", "GEB_ANZW", "GEB_TYP", "GEB_BAUJAHR", "GEB_EIGENTUM", "GEB_HEIZUNG", "GEB_ENERGIETRAEGER"];
const ZENSUS_UNIT = ["SATZART", "GEB_ID_Q", "INT_WHG_NR", "WOHN_NUTZUNG", "WOHN_LEER_DAUER", "WOHN_LEER_VERFUGBAR", "WOHN_LEER_GRUND", "WOHN_MIET", "WOHN_ANZBEW", "WOHN_NAME_1", "WOHN_VORNAME_1", "WOHN_NAME_2", "WOHN_VORNAME_2", "WOHN_FLAECHE", "WOHN_RAUMZ"];

/**
 * Zensus-Export erkennen und in zwei Tabellen mit Kopfzeile teilen. Die Wohnungen bekommen die Anschrift
 * ihres Gebäudes dazu, damit eine Zeile Objekt, Einheit, Bewohner und Miete enthält. null = kein Zensus-Export.
 */
export function splitZensus(rows: string[][]): SourceTable[] | null {
  const body = rows.filter((r) => r[0] === "1" || r[0] === "2");
  // die erste Zeile (Berichtseinheit, Quelle) darf abweichen
  if (body.length < 2 || body.length < rows.length - 1) return null;
  const buildings = body.filter((r) => r[0] === "1");
  const units = body.filter((r) => r[0] === "2");
  if (!buildings.length || !units.length) return null;
  if (buildings.some((r) => r.length !== ZENSUS_BUILDING.length) || units.some((r) => r.length !== ZENSUS_UNIT.length)) return null;
  const addr = new Map(buildings.map((b) => [b[1], { street: [b[7], b[8]].filter(Boolean).join(" "), zip: b[4], city: b[5] || b[3] }]));
  return [
    {
      name: "Zensus: Wohnungen",
      rows: [
        [...ZENSUS_UNIT, "OBJEKT", "STRASSE", "PLZ", "ORT"],
        ...units.map((u) => {
          const a = addr.get(u[1]);
          return [...u, a ? `${a.street}, ${a.city}` : u[1], a?.street ?? "", a?.zip ?? "", a?.city ?? ""];
        }),
      ],
    },
    { name: "Zensus: Gebäude", rows: [ZENSUS_BUILDING, ...buildings] },
  ];
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "object") return ""; // OLE-/Binärfelder
  return String(v).trim();
}

function readAccess(buf: Buffer, password?: string): SourceTable[] {
  const db = new MDBReader(buf, password ? { password } : undefined);
  const out: SourceTable[] = [];
  for (const name of db.getTableNames()) {
    const t = db.getTable(name);
    if (t.rowCount === 0) continue;
    const cols = t.getColumnNames();
    const data = t.getData({ rowLimit: MAX_IMPORT_ROWS });
    out.push({ name, rows: [cols, ...data.map((r) => cols.map((c) => cellText(r[c])))] });
  }
  // größte Tabellen zuerst: Stammdaten vor Hilfstabellen mit wenigen Zeilen
  return out.sort((a, b) => b.rows.length - a.rows.length);
}

/** Datei → Tabellen. Wirft mit lesbarer Meldung, wenn das Format nicht gelesen werden kann. */
export function readSource(bytes: ArrayBuffer, filename: string, password?: string): SourceTable[] {
  const buf = Buffer.from(bytes);
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const magic = buf.subarray(4, 19).toString("latin1");
  if (magic.startsWith("Standard Jet DB") || magic.startsWith("Standard ACE DB") || ext === "mdb" || ext === "accdb") {
    try {
      return readAccess(buf, password);
    } catch (e) {
      throw new Error(`Access-Datenbank nicht lesbar (${e instanceof Error ? e.message : "unbekannter Fehler"}). Ist sie mit einem Kennwort geschützt?`);
    }
  }
  if (buf.readUInt32LE(0) === 0x04034b50) return readXlsx(buf).map((s) => ({ name: s.name, rows: s.rows }));
  // altes Excel-Format (.xls, OLE2) ist binär: nicht geraten lesen
  if (buf.readUInt32BE(0) === 0xd0cf11e0) throw new Error("Das alte Excel-Format (.xls) wird nicht gelesen. Bitte in Excel als .xlsx oder CSV speichern.");
  const rows = parseCsv(decodeCsv(bytes));
  return splitZensus(rows) ?? [{ name: filename, rows }];
}
