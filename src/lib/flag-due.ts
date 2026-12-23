// Wiedervorlage für Umsätze „Zur Prüfung“: Kalendertage als JJJJ-MM-TT, ohne Uhrzeit und Zeitzone.

export const FLAG_DAYS_DEFAULT = 7;
export const FLAG_DAYS_MAX = 365;

/** Kalendertag aus einem Datumsfeld; null bei leerer oder ungültiger Eingabe. */
export function parseDue(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v ? d : null;
}

/** Heutiger Kalendertag in der Zeitzone des Rechners. */
export function todayIso(now = new Date()): string {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10);
}

/** Verschiebt die Wiedervorlage um Tage; ohne oder mit abgelaufenem Datum zählt ab heute. */
export function shiftDue(due: string, days: number, today: string): string {
  const from = parseDue(due) && due > today ? due : today;
  return new Date(+parseDue(from)! + days * 86_400_000).toISOString().slice(0, 10);
}
