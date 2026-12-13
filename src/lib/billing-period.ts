// Abrechnungszeitraum der Betriebskosten: 12 Monate ab dem Startmonat des Objekts.
// Startmonat 1 = Kalenderjahr (wie bisher). Das Abrechnungsjahr `year` ist das Jahr,
// in dem der Zeitraum beginnt: Start Mai, year 2025 = 01.05.2025 – 30.04.2026 („2025/26“).
// Kostenpositionen (CostEntry.year) gehören zum Abrechnungsjahr, nicht zum Kalenderjahr.

export interface BillingPeriod {
  year: number;
  /** 1–12 */
  startMonth: number;
  /** erster Tag 00:00 UTC */
  start: Date;
  /** letzter Tag 23:59:59 UTC */
  end: Date;
  /** erster Tag des Folgezeitraums 00:00 UTC */
  endExclusive: Date;
  /** "2025" bzw. "2025/26" */
  label: string;
  /** "01.05.2025 – 30.04.2026" */
  text: string;
}

/** Startmonat auf 1–12 begrenzen; alles Ungültige = Januar (Kalenderjahr). */
export function normalizeStartMonth(m: unknown): number {
  const n = Math.trunc(Number(m));
  return n >= 1 && n <= 12 ? n : 1;
}

export function billingPeriodLabel(year: number, startMonth = 1): string {
  return normalizeStartMonth(startMonth) === 1 ? String(year) : `${year}/${String((year + 1) % 100).padStart(2, "0")}`;
}

const fmt = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;

export function billingPeriod(year: number, startMonth = 1): BillingPeriod {
  const m = normalizeStartMonth(startMonth);
  const start = new Date(Date.UTC(year, m - 1, 1));
  const endExclusive = new Date(Date.UTC(year + 1, m - 1, 1));
  const end = new Date(endExclusive.getTime() - 1000);
  const lastDay = new Date(endExclusive.getTime() - 86_400_000);
  return { year, startMonth: m, start, end, endExclusive, label: billingPeriodLabel(year, m), text: `${fmt(start)} – ${fmt(lastDay)}` };
}

/** Abrechnungsjahr, in das ein Datum fällt (z. B. Start Mai: 15.03.2026 → 2025). */
export function billingYearOf(date: Date, startMonth = 1): number {
  const m = normalizeStartMonth(startMonth);
  return date.getUTCMonth() + 1 >= m ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
}

// Leistungszeitraum einer Kostenposition (CostEntry.serviceStart/serviceEnd): Kosten, die nicht
// genau zum Abrechnungszeitraum passen (Grundsteuer und Versicherung je Kalenderjahr, Müll je Quartal),
// gehen nur mit dem Anteil der Tage ein, der in den Abrechnungszeitraum fällt.

const DAY = 86_400_000;
const dayIndex = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY);

export interface ServiceShare {
  /** Tage des Leistungszeitraums im Abrechnungszeitraum */
  days: number;
  /** Tage des Leistungszeitraums (beide Grenzen inklusive) */
  totalDays: number;
  fraction: number;
  /** Teil-Leistungszeitraum im Abrechnungszeitraum, "01.05.2025 – 31.12.2025" */
  text: string;
}

/** Anteil eines Leistungszeitraums (Start und Ende inklusive) am Abrechnungszeitraum. */
export function serviceShare(serviceStart: Date, serviceEnd: Date, period: BillingPeriod): ServiceShare {
  const s = dayIndex(serviceStart);
  const e = dayIndex(serviceEnd);
  const totalDays = Math.max(0, e - s + 1);
  const from = Math.max(s, dayIndex(period.start));
  const to = Math.min(e, dayIndex(period.endExclusive) - 1);
  const days = Math.max(0, to - from + 1);
  const text = days ? `${fmt(new Date(from * DAY))} – ${fmt(new Date(to * DAY))}` : "";
  return { days, totalDays, fraction: totalDays ? days / totalDays : 0, text };
}

/** Prüft einen Leistungszeitraum: beide Daten oder keins, Ende nicht vor Start. */
export function servicePeriodError(start?: Date | null, end?: Date | null): string | null {
  if (!start && !end) return null;
  if (!start || !end) return "Leistungszeitraum: bitte Beginn und Ende angeben";
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "Leistungszeitraum: ungültiges Datum";
  if (dayIndex(end) < dayIndex(start)) return "Leistungszeitraum: Ende liegt vor dem Beginn";
  return null;
}
