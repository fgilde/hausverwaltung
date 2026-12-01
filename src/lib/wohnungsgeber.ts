import { date } from "@/lib/format";

export interface WohnungsgeberInput {
  landlordName: string; // Wohnungsgeber (Vermieter/Verwaltung)
  landlordAddress: string; // Straße, PLZ Ort
  landlordContact?: string[]; // Telefon/E-Mail (#76)
  tenantNames: string[]; // einziehende Personen
  dwellingAddress: string; // Anschrift der Wohnung
  moveInDate: Date | null; // Einzugsdatum
  place?: string; // Ort der Unterschrift (#55), z. B. aus der Verwaltungsanschrift
  signedOn?: string; // Datum der Unterschrift, bereits formatiert
  /** Eigentümer, wenn der Wohnungsgeber nicht selbst Eigentümer ist (§ 19 Abs. 3 Nr. 1 BMG, #127) */
  owner?: { name: string; address: string | null } | null;
}

/**
 * Textbausteine einer Wohnungsgeberbestätigung nach § 19 BMG. Reine Funktion,
 * damit der Pflichtinhalt testbar ist; das PDF baut daraus simplePdf.
 */
export function wohnungsgeberDocument(input: WohnungsgeberInput): { title: string; lines: string[]; signatureLine: number } {
  const tenants = input.tenantNames.filter(Boolean);
  const doc = {
    title: "Wohnungsgeberbestätigung",
    lines: [
      "gemäß § 19 Bundesmeldegesetz (BMG)",
      "",
      "Wohnungsgeber:",
      input.landlordName,
      input.landlordAddress,
      ...(input.landlordContact ?? []),
      "",
      ...(input.owner && input.owner.name.trim() && input.owner.name.trim() !== input.landlordName.trim()
        ? ["Eigentümer der Wohnung:", input.owner.name, ...(input.owner.address ? [input.owner.address] : []), ""]
        : []),
      "Anschrift der Wohnung:",
      input.dwellingAddress,
      "",
      `Art der Meldung: Einzug`,
      `Einzugsdatum: ${input.moveInDate ? date(input.moveInDate) : "—"}`,
      "",
      "Meldepflichtige Person(en):",
      ...(tenants.length ? tenants : ["—"]),
      "",
      "Hiermit wird der Einzug der oben genannten Person(en) in die",
      "genannte Wohnung bestätigt.",
      "",
      // Ort/Datum vorausgefüllt (#55), darunter Platz für die (digitale) Unterschrift
      [input.place, input.signedOn].filter(Boolean).join(", "),
      "",
      "",
      "",
      "____________________________",
      "Ort, Datum, Unterschrift Wohnungsgeber",
    ],
    signatureLine: 0,
  };
  // Unterschrift steht direkt über der Unterschriftslinie
  doc.signatureLine = doc.lines.indexOf("____________________________");
  return doc;
}
