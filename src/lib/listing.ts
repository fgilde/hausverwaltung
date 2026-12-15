// Inserat der Wohnung (Wohnungsakte): Text aus Stammdaten und Ausstattung, Export als OpenImmo-XML.
import { FEATURES, type Features } from "@/lib/unit-file";

export type ListingData = {
  unitLabel: string;
  area: number;
  rooms: number | null;
  street: string;
  zip: string;
  city: string;
  buildYear: number | null;
  features: Features;
  rentCold: number | null;
  prepayment: number | null;
  availableFrom: Date | null;
};

type Tr = (key: string, values?: Record<string, string | number>) => string;

const ENERGY_KEYS = ["energyType", "energyValue", "energyClass", "energySource", "energyValidUntil"];

/** Ausstattungszeilen: Ja/Nein-Merkmale als Liste, Auswahl und Jahre als „Merkmal: Wert“. */
export function featureLines(f: Features, tr: Tr): string[] {
  const out: string[] = [];
  for (const d of FEATURES) {
    if (ENERGY_KEYS.includes(d.key)) continue;
    const v = f[d.key];
    if (v == null || v === "" || v === false) continue;
    if (d.type === "bool") out.push(tr(`unitFile.feature.${d.key}`));
    else if (d.type === "select") {
      if (v === "KEIN") continue;
      out.push(`${tr(`unitFile.feature.${d.key}`)}: ${tr(`unitFile.opt.${d.key}.${v}`)}`);
    } else out.push(`${tr(`unitFile.feature.${d.key}`)}: ${v}`);
  }
  return out;
}

/** Pflichtangaben zum Energieausweis in Immobilienanzeigen (§ 87 GEG); null, wenn keine Angaben vorliegen. */
export function energyLine(f: Features, buildYear: number | null, tr: Tr): string | null {
  if (!f.energyType && f.energyValue == null && !f.energyClass) return null;
  const parts = [
    f.energyType ? tr(`unitFile.opt.energyType.${f.energyType}`) : null,
    f.energyValue != null && f.energyValue !== "" ? `${String(f.energyValue).replace(".", ",")} kWh/(m²·a)` : null,
    f.energySource ? `${tr("unitFile.feature.energySource")} ${f.energySource}` : null,
    buildYear ? `${tr("unitListing.buildYear")} ${buildYear}` : null,
    f.energyClass ? `${tr("unitFile.feature.energyClass")} ${f.energyClass}` : null,
  ].filter(Boolean);
  return `${tr("unitListing.energy")}: ${parts.join(", ")}`;
}

/** Inseratstext; Beträge über `money`, Datum über `day` formatiert. */
export function listingText(d: ListingData, tr: Tr, money: (x: number) => string, day: (x: Date) => string): string {
  const rooms = d.rooms != null ? String(d.rooms).replace(".", ",") : null;
  const area = String(d.area).replace(".", ",");
  const head = rooms
    ? tr("unitListing.headlineRooms", { rooms, area, city: d.city })
    : tr("unitListing.headline", { area, city: d.city });
  const facts = [
    d.rentCold != null ? `${tr("unitListing.rentCold")}: ${money(d.rentCold)}` : null,
    d.prepayment ? `${tr("unitListing.prepayment")}: ${money(d.prepayment)}` : null,
    d.rentCold != null && d.prepayment ? `${tr("unitListing.rentWarm")}: ${money(d.rentCold + d.prepayment)}` : null,
    d.availableFrom ? `${tr("unitListing.available")}: ${day(d.availableFrom)}` : null,
    d.buildYear ? `${tr("unitListing.buildYear")}: ${d.buildYear}` : null,
    `${tr("unitListing.location")}: ${d.zip} ${d.city}`,
  ].filter(Boolean);
  const feats = featureLines(d.features, tr);
  const energy = energyLine(d.features, d.buildYear, tr);
  return [
    head,
    "",
    ...facts,
    ...(feats.length ? ["", `${tr("unitListing.features")}:`, ...feats.map((x) => `– ${x}`)] : []),
    ...(energy ? ["", energy] : []),
  ].join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (x: number) => (Math.round(x * 100) / 100).toFixed(2);
const tag = (name: string, v: string | number | null | undefined) => (v == null || v === "" ? "" : `<${name}>${esc(String(v))}</${name}>`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * OpenImmo-XML (Version 1.2.7) für eine Mietwohnung: Lage, Preise, Flächen, Ausstattung, Energieausweis,
 * Freitexte und Bilder (Pfade relativ im ZIP). Grundgerüst ohne Anbieter-Kennungen der Portale.
 */
export function openImmoXml(
  d: ListingData & { id: string; title: string; text: string; provider: string },
  photos: { path: string; title: string; cover: boolean }[],
  now = new Date(),
): string {
  const f = d.features;
  const m = d.street.match(/^(.*?)\s+(\d+\s*\w?)$/);
  const street = m ? m[1] : d.street;
  const no = m ? m[2] : "";
  const floor = (v: string) => ({ PARKETT: "PARKETT", LAMINAT: "LAMINAT", VINYL: "KUNSTSTOFF", FLIESEN: "FLIESEN", TEPPICH: "TEPPICH", DIELEN: "DIELEN" })[v] ?? null;
  const heat = (v: string) => ({ ZENTRAL: "ZENTRAL", ETAGE: "ETAGE", FERNWAERME: "FERN", WAERMEPUMPE: "FUSSBODEN", EINZELOFEN: "OFEN" })[v] ?? null;
  const park = (v: string) => ({ STELLPLATZ: "FREIPLATZ", GARAGE: "GARAGE", TIEFGARAGE: "TIEFGARAGE" })[v] ?? null;
  const bath = [f.shower && 'DUSCHE="true"', f.bathtub && 'WANNE="true"', f.bathWindow && 'FENSTER="true"'].filter(Boolean).join(" ");
  const fl = typeof f.flooring === "string" ? floor(f.flooring) : null;
  const ht = typeof f.heating === "string" ? heat(f.heating) : null;
  const pk = typeof f.parking === "string" ? park(f.parking) : null;
  const ausstattung = [
    bath ? `<bad ${bath}/>` : "",
    f.fittedKitchen ? '<kueche EBK="true"/>' : "",
    fl ? `<boden ${fl}="true"/>` : "",
    ht ? `<heizungsart ${ht}="true"/>` : "",
    f.elevator ? '<fahrstuhl PERSONEN="true"/>' : "",
    pk ? `<stellplatzart ${pk}="true"/>` : "",
    f.cellar ? '<unterkellert keller="JA"/>' : "",
    f.guestWc ? "<gaestewc>true</gaestewc>" : "",
  ].join("");
  const balcony = f.balcony === "BALKON" || f.balcony === "LOGGIA" ? 1 : 0;
  const terrace = f.balcony === "TERRASSE" ? 1 : 0;
  const energy = f.energyType
    ? `<energiepass><epart>${f.energyType === "BEDARF" ? "BEDARF" : "VERBRAUCH"}</epart>` +
      tag("gueltig_bis", typeof f.energyValidUntil === "string" ? f.energyValidUntil : null) +
      (f.energyType === "BEDARF" ? tag("endenergiebedarf", f.energyValue as number) : tag("energieverbrauchkennwert", f.energyValue as number)) +
      tag("primaerenergietraeger", f.energySource as string) +
      tag("wertklasse", f.energyClass as string) +
      tag("baujahr", d.buildYear) +
      "<jahrgang>2014</jahrgang><gebaeudeart>WOHN</gebaeudeart></energiepass>"
    : "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<openimmo>",
    `<uebertragung art="OFFLINE" umfang="TEIL" modus="CHANGE" version="1.2.7" sendersoftware="HaVeWa" senderversion="1" techn_email="" timestamp="${now.toISOString().slice(0, 19)}"/>`,
    `<anbieter><anbieternr/><firma>${esc(d.provider)}</firma><openimmo_anid>HAVEWA</openimmo_anid>`,
    "<immobilie>",
    '<objektkategorie><nutzungsart WOHNEN="true" GEWERBE="false"/><vermarktungsart KAUF="false" MIETE_PACHT="true"/><objektart><wohnung wohnungtyp="ETAGE"/></objektart></objektkategorie>',
    `<geo>${tag("plz", d.zip)}${tag("ort", d.city)}${tag("strasse", street)}${tag("hausnummer", no)}<land iso_land="DEU"/></geo>`,
    `<kontaktperson>${tag("name", d.provider)}</kontaktperson>`,
    `<preise>${d.rentCold != null ? tag("kaltmiete", num(d.rentCold)) : ""}${d.prepayment ? tag("nebenkosten", num(d.prepayment)) : ""}${d.rentCold != null && d.prepayment ? tag("warmmiete", num(d.rentCold + d.prepayment)) : ""}</preise>`,
    `<flaechen>${tag("wohnflaeche", num(d.area))}${d.rooms != null ? tag("anzahl_zimmer", d.rooms) : ""}${balcony ? tag("anzahl_balkone", balcony) : ""}${terrace ? tag("anzahl_terrassen", terrace) : ""}</flaechen>`,
    `<ausstattung>${ausstattung}</ausstattung>`,
    `<zustand_angaben>${tag("baujahr", d.buildYear)}${energy}</zustand_angaben>`,
    `<freitexte>${tag("objekttitel", d.title)}${tag("objektbeschreibung", d.text)}</freitexte>`,
    `<anhaenge>${photos
      .map((p) => `<anhang location="EXTERN" gruppe="${p.cover ? "TITELBILD" : "BILD"}">${tag("anhangtitel", p.title)}<format>${esc(p.path.split(".").pop() ?? "jpg")}</format><daten>${tag("pfad", p.path)}</daten></anhang>`)
      .join("")}</anhaenge>`,
    `<verwaltung_objekt><objektadresse_freigeben>false</objektadresse_freigeben>${d.availableFrom ? tag("verfuegbar_ab", iso(d.availableFrom)) : ""}</verwaltung_objekt>`,
    `<verwaltung_techn>${tag("objektnr_extern", d.unitLabel)}<aktion aktionart="CHANGE"/>${tag("openimmo_obid", d.id)}${tag("stand_vom", iso(now))}</verwaltung_techn>`,
    "</immobilie>",
    "</anbieter>",
    "</openimmo>",
    "",
  ].join("\n");
}
