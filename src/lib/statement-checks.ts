// Plausibilitätsprüfung einer Betriebskostenabrechnung vor dem Versand.
import { statementDeadline } from "@/lib/statement-run";

const DAY = 86_400_000;

export type CheckCost = {
  type: string;
  amount: number; // Anteil im Abrechnungszeitraum
  umlagefaehig: boolean;
  serviceStart: Date | null;
  serviceEnd: Date | null;
};

export type StatementCheck =
  | { level: "error" | "warning"; code: "deadlinePassed" | "deadlineSoon"; params: { date: Date; days: number } }
  | { level: "warning"; code: "missingType"; params: { type: string; prev: number } }
  | { level: "warning"; code: "changedType"; params: { type: string; prev: number; now: number; pct: number } }
  | { level: "warning"; code: "serviceGap"; params: { type: string; days: number; totalDays: number } }
  | { level: "warning"; code: "noPrepayment"; params: { unit: string } }
  | { level: "warning"; code: "movedOut"; params: { unit: string; date: Date } };

/** Summe der umlagefähigen Kosten je Kostenart. */
export function sumByType(costs: CheckCost[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of costs) if (c.umlagefaehig) m.set(c.type, Math.round(((m.get(c.type) ?? 0) + c.amount) * 100) / 100);
  return m;
}

/** Tage des Abrechnungszeitraums, die die Leistungszeiträume einer Kostenart abdecken (ohne Zeitraum = ganz). */
export function coveredDays(costs: CheckCost[], start: Date, end: Date): number {
  const total = Math.round((+end - +start) / DAY) + 1;
  if (costs.some((c) => !c.serviceStart || !c.serviceEnd)) return total;
  const ranges = costs
    .map((c) => [Math.max(+c.serviceStart!, +start), Math.min(+c.serviceEnd!, +end)] as const)
    .filter(([a, b]) => b >= a)
    .sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of ranges) {
    const last = merged.at(-1);
    if (last && a <= last[1] + DAY) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const days = merged.reduce((n, [a, b]) => n + Math.round((b - a) / DAY) + 1, 0);
  return Math.min(days, total);
}

/** Schwellen für den Vorjahresvergleich: Abweichung ab 25 % und mindestens 50 (Währung). */
const CHANGE_PCT = 25;
const CHANGE_MIN = 50;

export function statementChecks(s: {
  costs: CheckCost[];
  prevCosts: CheckCost[] | null;
  period: { start: Date; end: Date };
  sentAt: Date | null;
  units: { label: string; leaseId: string | null; prepayment: number; flatRate: boolean; movedOut?: Date | null }[];
  now?: Date;
}): StatementCheck[] {
  const now = s.now ?? new Date();
  const out: StatementCheck[] = [];
  // Laufender Zeitraum: Kosten sind naturgemäß unvollständig, Vergleich und Lücken erst nach Ende
  const running = +now <= +s.period.end;

  // Frist § 556 Abs. 3 BGB
  if (!s.sentAt) {
    const deadline = statementDeadline(s.period.end);
    const days = Math.ceil((+deadline - +now) / DAY);
    if (days < 0) out.push({ level: "error", code: "deadlinePassed", params: { date: deadline, days: -days } });
    else if (days <= 60 && +now > +s.period.end) out.push({ level: "warning", code: "deadlineSoon", params: { date: deadline, days } });
  }

  // Vorjahresvergleich je umlagefähiger Kostenart
  if (!running && s.prevCosts && s.prevCosts.length) {
    const cur = sumByType(s.costs);
    const prev = sumByType(s.prevCosts);
    for (const [type, p] of prev) {
      const n = cur.get(type);
      if (n == null) {
        if (Math.abs(p) >= 0.01) out.push({ level: "warning", code: "missingType", params: { type, prev: p } });
        continue;
      }
      const diff = n - p;
      if (Math.abs(diff) >= CHANGE_MIN && p !== 0 && Math.abs(diff / p) * 100 >= CHANGE_PCT)
        out.push({ level: "warning", code: "changedType", params: { type, prev: p, now: n, pct: Math.round((diff / p) * 100) } });
    }
  }

  // Lücken im Leistungszeitraum je Kostenart (z. B. nur 11 von 12 Monaten erfasst)
  const byType = new Map<string, CheckCost[]>();
  for (const c of s.costs) if (c.umlagefaehig) byType.set(c.type, [...(byType.get(c.type) ?? []), c]);
  const totalDays = Math.round((+s.period.end - +s.period.start) / DAY) + 1;
  if (!running) for (const [type, cs] of byType) {
    const days = coveredDays(cs, s.period.start, s.period.end);
    if (days < totalDays - 1) out.push({ level: "warning", code: "serviceGap", params: { type, days, totalDays } });
  }

  // Mietverhältnisse ohne Vorauszahlung (und ohne Pauschale): meist fehlt die NK-Komponente am Vertrag
  for (const u of s.units)
    if (u.leaseId && !u.flatRate && u.prepayment === 0) out.push({ level: "warning", code: "noPrepayment", params: { unit: u.label } });

  // Alle Mieter ausgezogen, Vertrag ohne Ende: abgerechnet würde bis zum Ende des Zeitraums (#287)
  for (const u of s.units) if (u.movedOut) out.push({ level: "warning", code: "movedOut", params: { unit: u.label, date: u.movedOut } });

  return out;
}
