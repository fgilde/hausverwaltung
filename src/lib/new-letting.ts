// Neuvermietung beim Mieterwechsel: Vorschläge für die neue Kaltmiete und Mietpreisbremse (§§ 556d–556f BGB).

export const BRAKE_EXEMPTIONS = ["MODERNISIERUNG", "NEUBAU"] as const;
export type BrakeExemption = (typeof BRAKE_EXEMPTIONS)[number];

export type LettingInput = {
  area: number;
  /** Kaltmiete des Vormieters (§ 556e Abs. 1: darf trotz Mietpreisbremse wieder verlangt werden). */
  prevRent: number | null;
  /** Vergleichsmiete laut Mietspiegel je m², einschließlich Zu-/Abschlag der Einheit. */
  perM2: { low: number; mid: number; high: number } | null;
  /** Mietpreisbremse gilt am Ort. */
  brake: boolean;
  /** Ausnahme nach § 556f: erste Vermietung nach umfassender Modernisierung bzw. Neubau (Nutzung nach dem 1.10.2014). */
  exemption: BrakeExemption | null;
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const floor2 = (x: number) => Math.floor(x * 100 + 1e-6) / 100;

/**
 * Vorschläge für die neue Kaltmiete. cap = Obergrenze nach der Mietpreisbremse: Vergleichsmiete (Mittelwert)
 * + 10 %, mindestens die Vormiete; null, wenn keine Bremse gilt, eine Ausnahme greift oder kein Mietspiegel passt.
 */
export function lettingOptions(i: LettingInput) {
  const span = i.perM2 && i.area > 0
    ? { low: r2(i.perM2.low * i.area), mid: r2(i.perM2.mid * i.area), high: r2(i.perM2.high * i.area) }
    : null;
  const limited = i.brake && !i.exemption;
  const brakeCap = limited && i.perM2 && i.area > 0 ? floor2(i.perM2.mid * 1.1 * i.area) : null;
  const cap = brakeCap == null ? null : Math.max(brakeCap, i.prevRent ?? 0);
  return {
    prev: i.prevRent,
    span,
    brakeCap,
    cap,
    /** Die Obergrenze kommt aus der Vormiete (§ 556e), nicht aus dem Mietspiegel. */
    capFromPrev: cap != null && brakeCap != null && (i.prevRent ?? 0) > brakeCap,
    /** Bremse gilt, aber ohne passenden Mietspiegel lässt sich die Grenze nicht berechnen. */
    capUnknown: limited && brakeCap == null,
  };
}

export type LettingOptions = ReturnType<typeof lettingOptions>;

/** Liegt die gewählte Miete über der Obergrenze der Mietpreisbremse? */
export function exceedsCap(rent: number, o: LettingOptions): boolean {
  return o.cap != null && rent > o.cap + 0.005;
}
