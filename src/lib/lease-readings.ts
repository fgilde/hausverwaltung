const DAY = 86_400_000;
/** Ablesung zu Ein- oder Auszug: so viele Tage darf sie neben dem Vertragsbeginn bzw. -ende liegen */
export const HANDOVER_DAYS = 14;

type Row = { id: string; date: Date; value: number };

/** Verbrauch seit der vorigen Ablesung je Ablesung; null bei der ersten */
export function usedSince(readings: Row[]): Map<string, number | null> {
  const asc = [...readings].sort((a, b) => a.date.getTime() - b.date.getTime());
  return new Map(asc.map((r, i) => [r.id, i ? Math.round((r.value - asc[i - 1].value) * 10_000) / 10_000 : null]));
}

/**
 * Ablesungen der Mietzeit (#368). Fehlt eine Ablesung rund um Einzug oder Auszug, zählt die nächstgelegene
 * kurz davor bzw. danach. Der Verbrauch beginnt mit der ersten Ablesung der Mietzeit, nicht beim Vormieter.
 */
export function leaseReadings<T extends Row>(readings: T[], start: Date, end: Date | null): { reading: T; used: number | null }[] {
  const s = start.getTime();
  const e = end?.getTime() ?? Infinity;
  const near = HANDOVER_DAYS * DAY;
  const asc = [...readings].sort((a, b) => a.date.getTime() - b.date.getTime());
  const at = (r: T) => r.date.getTime();
  const rows = asc.filter((r) => at(r) >= s && at(r) <= e);
  if (!rows.some((r) => at(r) <= s + near)) {
    const before = asc.filter((r) => at(r) < s && at(r) >= s - near).at(-1);
    if (before) rows.unshift(before);
  }
  if (!rows.some((r) => at(r) >= Math.max(s, e - near))) {
    const after = asc.find((r) => at(r) > e && at(r) <= e + near);
    if (after) rows.push(after);
  }
  const used = usedSince(rows);
  return rows.map((reading) => ({ reading, used: used.get(reading.id) ?? null })).reverse();
}
