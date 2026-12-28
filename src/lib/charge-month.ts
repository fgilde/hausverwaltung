// Auswahl für den Sollstellungslauf: ein Feld „Dezember 2027“ statt freier Eingabe (2026-13 ging durch)

const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}`;

/**
 * Vorschlag: der Monat nach der letzten Miet-Sollstellung, ohne eine erzeugt: der laufende Monat. Lücken davor
 * (z. B. gelöschte, weil erlassen) werden bewusst nicht vorgeschlagen.
 */
export function nextChargeMonth(lastPeriod: Date | null, today: Date): string {
  if (!lastPeriod) return key(today.getUTCFullYear(), today.getUTCMonth());
  const d = new Date(Date.UTC(lastPeriod.getUTCFullYear(), lastPeriod.getUTCMonth() + 1, 1));
  return key(d.getUTCFullYear(), d.getUTCMonth());
}

/** Monate von zwei Jahren vor bis ein Jahr nach dem Vorschlag, neueste zuerst. */
export function chargeMonthOptions(selected: string, locale: string): { value: string; label: string }[] {
  const [y, m] = selected.split("-").map(Number);
  const fmt = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const out: { value: string; label: string }[] = [];
  for (let i = 12; i >= -24; i--) {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    out.push({ value: key(d.getUTCFullYear(), d.getUTCMonth()), label: fmt.format(d) });
  }
  return out;
}
