import { describe, expect, it } from "vitest";
import { listingText, openImmoXml, type ListingData } from "./listing";

const tr = (k: string, v?: Record<string, string | number>) =>
  v ? `${k}(${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(",")})` : k;
const money = (x: number) => `${x.toFixed(2)} €`;
const day = (d: Date) => d.toISOString().slice(0, 10);

const data: ListingData = {
  unitLabel: "1. OG links",
  area: 62.5,
  rooms: 2.5,
  street: "Musterweg 12a",
  zip: "40000",
  city: "Düsseldorf",
  buildYear: 1960,
  features: {
    shower: true,
    bathtub: false,
    fittedKitchen: true,
    flooring: "PARKETT",
    balcony: "KEIN",
    bathYear: 2019,
    energyType: "VERBRAUCH",
    energyValue: 128.4,
    energySource: "Gas",
    energyClass: "D",
  },
  rentCold: 650,
  prepayment: 180,
  availableFrom: new Date("2027-02-01T00:00:00Z"),
};

describe("Inserat", () => {
  it("Text mit Kopf, Preisen, Ausstattung und Energieangaben", () => {
    const s = listingText(data, tr, money, day);
    const lines = s.split("\n");
    expect(lines[0]).toBe("unitListing.headlineRooms(rooms=2,5,area=62,5,city=Düsseldorf)");
    expect(s).toContain("unitListing.rentCold: 650.00 €");
    expect(s).toContain("unitListing.rentWarm: 830.00 €");
    expect(s).toContain("unitListing.available: 2027-02-01");
    expect(s).toContain("– unitFile.feature.shower");
    expect(s).not.toContain("bathtub");
    expect(s).not.toContain("balcony"); // KEIN entfällt
    expect(s).toContain("– unitFile.feature.flooring: unitFile.opt.flooring.PARKETT");
    expect(s).toContain("– unitFile.feature.bathYear: 2019");
    // Pflichtangaben § 87 GEG in einer Zeile, nicht in der Ausstattungsliste
    expect(s).toContain(
      "unitListing.energy: unitFile.opt.energyType.VERBRAUCH, 128,4 kWh/(m²·a), unitFile.feature.energySource Gas, unitListing.buildYear 1960, unitFile.feature.energyClass D",
    );
    expect(s).not.toContain("– unitFile.feature.energy");
  });

  it("OpenImmo-XML: Adresse getrennt, Preise, Energieausweis, Bilder", () => {
    const x = openImmoXml(
      { ...data, id: "u1", title: "Titel & mehr", text: "Beschreibung <b>", provider: "Muster GbR" },
      [{ path: "bilder/01-kueche.jpg", title: "Küche", cover: true }],
      new Date("2026-12-15T10:00:00Z"),
    );
    expect(x).toContain("<strasse>Musterweg</strasse><hausnummer>12a</hausnummer>");
    expect(x).toContain("<kaltmiete>650.00</kaltmiete><nebenkosten>180.00</nebenkosten><warmmiete>830.00</warmmiete>");
    expect(x).toContain("<wohnflaeche>62.50</wohnflaeche><anzahl_zimmer>2.5</anzahl_zimmer>");
    expect(x).toContain("<epart>VERBRAUCH</epart>");
    expect(x).toContain("<energieverbrauchkennwert>128.4</energieverbrauchkennwert>");
    expect(x).toContain("<objekttitel>Titel &amp; mehr</objekttitel>");
    expect(x).toContain("<objektbeschreibung>Beschreibung &lt;b&gt;</objektbeschreibung>");
    expect(x).toContain('gruppe="TITELBILD"');
    expect(x).toContain("<verfuegbar_ab>2027-02-01</verfuegbar_ab>");
  });
});
