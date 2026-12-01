// CO2-Kostenaufteilung (#125): Stufenmodell für Wohngebäude nach der Anlage zum CO2KostAufG (§ 5),
// Nichtwohngebäude (§ 8) hälftig. Untergrenzen in kg CO2 je m² Wohnfläche und Jahr, Vermieteranteil in %.
// ponytail: gemischt genutzte Gebäude laufen übers Stufenmodell; Kürzungen nach § 9 (Denkmalschutz,
// Milieuschutz) bei Bedarf als Override am Kostenposten ergänzen.
const STAGES: [number, number][] = [
  [0, 0], [12, 10], [17, 20], [22, 30], [27, 40], [32, 50], [37, 60], [42, 70], [47, 80], [52, 95],
];

export interface Co2Split {
  cost: number;
  kg: number;
  area: number;
  kgPerM2: number;
  /** Stufe 1..10; null bei Nichtwohngebäuden (keine Stufen) */
  stage: number | null;
  landlordPct: number;
  landlordAmount: number;
}

/** Einstufung und Vermieteranteil an den CO2-Kosten `cost` bei `kg` CO2 im Jahr und `area` m² Fläche. */
export function co2Split(cost: number, kg: number, area: number, nonResidential = false): Co2Split {
  const kgPerM2 = area > 0 ? Math.round((kg / area) * 10) / 10 : 0;
  const stage = nonResidential ? null : STAGES.reduce((s, [min], i) => (kgPerM2 >= min ? i + 1 : s), 1);
  const landlordPct = stage === null ? 50 : STAGES[stage - 1][1];
  return { cost, kg, area, kgPerM2, stage, landlordPct, landlordAmount: Math.round(cost * landlordPct) / 100 };
}
