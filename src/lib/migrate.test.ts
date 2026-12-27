import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import { parseImportDate, parseImportNumber, splitName, suggestMapping } from "./migrate-fields";
import { readSource, splitZensus } from "./migrate-source";

describe("Spaltenerkennung", () => {
  it("Mieterliste: Straße/PLZ/Ort gehören zum Objekt, Name ist der Mieter", () => {
    const h = ["Objekt", "Straße", "PLZ", "Ort", "Whg-Nr.", "Wohnfläche", "Name", "Vorname", "Mietbeginn", "Kaltmiete", "NK-Vorauszahlung", "Kaution"];
    expect(suggestMapping(h)).toEqual({
      propertyName: 0, propertyStreet: 1, propertyZip: 2, propertyCity: 3, unitLabel: 4, area: 5,
      lastName: 6, firstName: 7, leaseStart: 8, rentCold: 9, prepayNk: 10, deposit: 11,
    });
  });

  it("Adressliste: Name und Anschrift gehören zur Person", () => {
    expect(suggestMapping(["Adress-Nr", "Anrede", "Name", "Vorname", "Strasse", "PLZ", "Ort", "E-Mail", "IBAN"])).toEqual({
      personRef: 0, salutation: 1, lastName: 2, firstName: 3, personStreet: 4, personZip: 5, personCity: 6, email: 7, iban: 8,
    });
  });

  it("Mietertabelle mit Objektnummer: Name ist der Mieter, nicht das Objekt", () => {
    expect(suggestMapping(["AdressNr", "ObjektNr", "Einheit", "Anrede", "Name", "Vorname", "Mietbeginn", "Kaltmiete"])).toEqual({
      personRef: 0, propertyRef: 1, unitLabel: 2, salutation: 3, lastName: 4, firstName: 5, leaseStart: 6, rentCold: 7,
    });
    expect(suggestMapping(["ObjektNr", "Bezeichnung", "Fläche"])).toMatchObject({ propertyRef: 0, unitLabel: 1, area: 2 });
  });

  it("Objektliste und Einheitenliste über die Objektnummer", () => {
    expect(suggestMapping(["Objekt-Nr.", "Bezeichnung", "Straße", "PLZ", "Ort"])).toEqual({ propertyRef: 0, propertyName: 1, propertyStreet: 2, propertyZip: 3, propertyCity: 4 });
    expect(suggestMapping(["ObjektNr", "Einheit", "Fläche", "Zimmer", "MEA"])).toEqual({ propertyRef: 0, unitLabel: 1, area: 2, rooms: 3, mea: 4 });
  });
});

describe("Werte", () => {
  it("Namen", () => {
    expect(splitName("Müller, Anna")).toEqual({ firstName: "Anna", lastName: "Müller" });
    expect(splitName("Anna Maria Müller")).toEqual({ firstName: "Anna Maria", lastName: "Müller" });
    expect(splitName("Herr Jan von der Heide")).toEqual({ firstName: "Jan", lastName: "von der Heide" });
    expect(splitName("Muster Immobilien GmbH")).toEqual({ firstName: "", lastName: "Muster Immobilien GmbH" });
  });

  it("Datum", () => {
    const iso = (v: string) => parseImportDate(v)?.toISOString().slice(0, 10) ?? null;
    expect(iso("01.03.2019")).toBe("2019-03-01");
    expect(iso("1.3.19")).toBe("2019-03-01");
    expect(iso("2019-03-01 00:00:00")).toBe("2019-03-01");
    expect(iso("43525")).toBe("2019-03-01"); // Excel-Seriennummer
    expect(iso("31.02.2019")).toBeNull();
    expect(iso("unbefristet")).toBeNull();
  });

  it("Zahlen", () => {
    expect(parseImportNumber("1.234,56 €")).toBe(1234.56);
    expect(parseImportNumber("1\u00a0234,56\u00a0₴")).toBe(1234.56);
    expect(parseImportNumber("1 234,56 грн.")).toBe(1234.56);
    expect(parseImportNumber("1234.56 UAH")).toBe(1234.56);
    expect(parseImportNumber("65,5 m²")).toBe(65.5);
    expect(parseImportNumber("1'234.50")).toBe(1234.5);
    expect(parseImportNumber("k. A.")).toBeNull();
  });
});

// kleinste gültige .xlsx: Zip mit Arbeitsmappe, gemeinsamem Text und einem Blatt
function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(content, "utf8"));
    const n = Buffer.from(name, "utf8");
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(n.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt16LE(n.length, 28);
    cd.writeUInt32LE(offset, 42);
    local.push(head, n, data);
    central.push(cd, n);
    offset += 30 + n.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cdBuf, end]);
}
const bytes = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;

describe("Quellen", () => {
  it("Excel: Blätter, gemeinsame Texte, Lücken in der Zeile", () => {
    const xlsx = zip({
      "xl/workbook.xml": `<workbook xmlns:r="x"><sheets><sheet name="Mieter" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>Name</t></si><si><t xml:space="preserve">Kaltmiete</t></si><si><r><t>Mül</t></r><r><t>ler</t></r></si></sst>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>512.5</v></c></row></sheetData></worksheet>`,
    });
    expect(readSource(bytes(xlsx), "liste.xlsx")).toEqual([{ name: "Mieter", rows: [["Name", "", "Kaltmiete"], ["Müller", "", "512.5"]] }]);
  });

  it("CSV in Windows-1252 mit Semikolon", () => {
    const csv = Buffer.from("Stra\xdfe;Ort\r\nHauptstra\xdfe 1;K\xf6ln\r\n", "latin1");
    expect(readSource(bytes(csv), "objekte.csv")[0].rows).toEqual([["Straße", "Ort"], ["Hauptstraße 1", "Köln"]]);
  });

  it("altes .xls wird mit Hinweis abgelehnt", () => {
    const xls = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(40)]);
    expect(() => readSource(bytes(xls), "alt.xls")).toThrow(/\.xlsx oder CSV/);
  });

  it("Zensus-Export: Wohnungen bekommen die Anschrift ihres Gebäudes", () => {
    const b = ["1", "G1", "09162000", "München", "80331", "München", "", "Hauptstr.", "5", "", "", "", "", "1", "6", "1", "1975", "1", "1", "1"];
    const u = ["2", "G1", "W3", "1", "", "", "", "640", "2", "Alt", "Anna", "", "", "71", "3"];
    const t = splitZensus([["BE1", "Quelle"], b, u])!;
    expect(t[0].rows[1].slice(-4)).toEqual(["Hauptstr. 5, München", "Hauptstr. 5", "80331", "München"]);
    expect(suggestMapping(t[0].rows[0])).toMatchObject({ unitLabel: 2, rentCold: 7, lastName: 9, firstName: 10, area: 13, rooms: 14, propertyStreet: 16, propertyZip: 17, propertyCity: 18 });
    expect(splitZensus([["a", "b"], ["c", "d"]])).toBeNull();
  });
});
