import { extrapolateConsumption } from "@/lib/allocation/heating-degree-days";

type Reading = { value: unknown; date: Date };
type MeterInput = { type?: string; readings: Reading[] };

/**
 * Heiz-/Warmwasserverbrauch einer Einheit im Jahr aus den Zählerständen (Ablesedifferenz je Zähler).
 * Zählerwechsel (#141): alter und neuer Zähler derselben Art zählen zusammen, hochgerechnet wird
 * nur über den gemeinsamen Ablesezeitraum, nicht jeder Teil einzeln aufs Jahr.
 */
export function meterConsumption(meters: MeterInput[]): number {
  const byType = new Map<string, { measured: number; dates: Date[] }>();
  for (const m of meters) {
    if (m.readings.length < 2) continue;
    const vals = m.readings.map((r) => Number(r.value));
    const g = byType.get(m.type ?? "") ?? { measured: 0, dates: [] };
    g.measured += Math.max(...vals) - Math.min(...vals);
    g.dates.push(...m.readings.map((r) => r.date));
    byType.set(m.type ?? "", g);
  }
  // HeizkostenV §9b: unterjährige Ableseperiode auf Jahreswert hochrechnen.
  return [...byType.values()].reduce((sum, g) => {
    const t = g.dates.map((d) => d.getTime());
    return sum + extrapolateConsumption(g.measured, new Date(Math.min(...t)), new Date(Math.max(...t)));
  }, 0);
}

/** Ablesung höchstens so weit vom Ein-/Auszugstag entfernt (Übergabe am Wochenende o. Ä.). */
export const READING_TOLERANCE_DAYS = 7;
const TOL = READING_TOLERANCE_DAYS * 86_400_000;

/**
 * Anteil je Mietverhältnis am Verbrauch der Einheit aus Zwischenablesungen (#145): Mieter A trägt
 * Anfangsstand bis Ablesung beim Auszug, Mieter B ab da bis Endstand. Liegt ein Ein- oder Auszug
 * innerhalb des Ablesezeitraums eines Zählers, braucht er dort eine Ablesung (± 7 Tage), sonst null
 * und die Abrechnung verteilt wie bisher nach Zeitanteil. Verbrauch im Leerstand trägt niemand hier,
 * also der Vermieter. Zählerarten werden getrennt gerechnet und nach ihrem Anteil am Verbrauch der
 * Einheit (wie meterConsumption) gewichtet. null auch, wenn kein Wechsel im Ablesezeitraum liegt.
 */
export function leaseReadingShares(
  meters: MeterInput[],
  periods: { id: string; from: Date; to: Date }[],
): Record<string, number> | null {
  const total = meterConsumption(meters);
  if (!periods.length || total <= 0) return null;
  const byType = new Map<string, { t: number; v: number }[][]>();
  for (const m of meters) {
    if (m.readings.length < 2) continue;
    const rs = m.readings.map((r) => ({ t: r.date.getTime(), v: Number(r.value) })).sort((a, b) => a.t - b.t);
    byType.set(m.type ?? "", [...(byType.get(m.type ?? "") ?? []), rs]);
  }
  let split = false;
  // Stand am Stichtag: außerhalb des Ablesezeitraums der erste bzw. letzte Stand, sonst die nächste Ablesung
  const at = (rs: { t: number; v: number }[], t: number): number | null => {
    if (t <= rs[0].t) return rs[0].v;
    if (t >= rs[rs.length - 1].t) return rs[rs.length - 1].v;
    const near = rs.filter((r) => Math.abs(r.t - t) <= TOL).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0];
    if (near) split = true;
    return near?.v ?? null;
  };
  const shares: Record<string, number> = Object.fromEntries(periods.map((p) => [p.id, 0]));
  for (const [type, ms] of byType) {
    const measured = ms.reduce((s, rs) => s + Math.max(0, rs[rs.length - 1].v - rs[0].v), 0);
    if (measured <= 0) continue;
    const weight = meterConsumption(ms.map((rs) => ({ type, readings: rs.map((r) => ({ value: r.v, date: new Date(r.t) })) }))) / total;
    for (const p of periods) {
      let used = 0;
      for (const rs of ms) {
        const a = at(rs, p.from.getTime());
        const b = at(rs, p.to.getTime());
        if (a == null || b == null) return null;
        used += Math.max(0, b - a);
      }
      shares[p.id] += (weight * used) / measured;
    }
  }
  return split ? shares : null;
}
