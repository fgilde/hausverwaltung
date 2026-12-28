// Gesellschafter einer GbR bzw. Bruchteilsgemeinschaft (Issue 05): Anteile, Konto, Kapitalabruf.

export const PARTNER_ENTRY_TYPES = [
  "FORDERUNG",
  "EINLAGE",
  "AUSLAGE",
  "ERSTATTUNG",
  "ENTNAHME",
] as const;
export type PartnerEntryType = (typeof PARTNER_ENTRY_TYPES)[number];

/** Richtung der Bankbuchung, die zu einer Buchungsart passt; null = ohne Bankbuchung (Forderung, Auslage). */
export function bankDirectionFor(
  type: PartnerEntryType,
): "EINGANG" | "AUSGANG" | null {
  if (type === "EINLAGE") return "EINGANG";
  if (type === "ERSTATTUNG" || type === "ENTNAHME") return "AUSGANG";
  return null;
}

export type PartnerPeriod = { validFrom: Date | null; validTo: Date | null };

/** Ist die Beteiligung an diesem Tag gültig? Grenzen einschließlich. */
export const activeAt = (p: PartnerPeriod, at: Date) =>
  (!p.validFrom || p.validFrom <= at) && (!p.validTo || p.validTo >= at);

const cents = (x: number) => Math.round(x * 100);

/**
 * Betrag nach Anteilen auf Beteiligte verteilen, centgenau: abrunden, Restcents nach größtem Rest
 * (bei Gleichstand in Eingabereihenfolge). Summe der Teile = Betrag.
 */
export function distributeByShare<T extends { share: number }>(
  amount: number,
  partners: T[],
): { partner: T; amount: number }[] {
  const total = partners.reduce((s, p) => s + p.share, 0);
  if (!(total > 0)) return [];
  const all = cents(amount);
  const raw = partners.map((p) => (all * p.share) / total);
  const base = raw.map(Math.floor);
  let rest = all - base.reduce((s, x) => s + x, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (rest <= 0) break;
    base[o.i]++;
    rest--;
  }
  return partners.map((p, i) => ({ partner: p, amount: base[i] / 100 }));
}

export type PartnerBalance = {
  forderungen: number;
  einlagen: number;
  auslagen: number;
  erstattungen: number;
  entnahmen: number;
  /** noch einzuzahlen (negativ = mehr eingezahlt als gefordert) */
  openContribution: number;
  /** noch zu erstatten an den Gesellschafter */
  openRefund: number;
  /** Einlagen minus Entnahmen */
  netCapital: number;
};

/** Saldo eines Gesellschafterkontos aus seinen Buchungen. */
export function partnerBalance(
  entries: { type: string; amount: unknown }[],
): PartnerBalance {
  const sum = (t: PartnerEntryType) =>
    cents(
      entries
        .filter((e) => e.type === t)
        .reduce((s, e) => s + Number(e.amount), 0),
    ) / 100;
  const forderungen = sum("FORDERUNG");
  const einlagen = sum("EINLAGE");
  const auslagen = sum("AUSLAGE");
  const erstattungen = sum("ERSTATTUNG");
  const entnahmen = sum("ENTNAHME");
  return {
    forderungen,
    einlagen,
    auslagen,
    erstattungen,
    entnahmen,
    openContribution: cents(forderungen - einlagen) / 100,
    openRefund: cents(auslagen - erstattungen) / 100,
    netCapital: cents(einlagen - entnahmen) / 100,
  };
}

/**
 * Ältester Kapitalabruf, den der Gesellschafter noch nicht voll eingezahlt hat (#311): Einlageforderungen
 * und Einlagen mit derselben callId gegeneinander, ältester Stichtag zuerst. null = kein offener Abruf.
 */
export function openCallId(
  entries: { type: string; amount: unknown; callId: string | null; date: Date }[],
): string | null {
  const calls = new Map<string, { date: Date; open: number }>();
  for (const e of entries) {
    if (!e.callId || (e.type !== "FORDERUNG" && e.type !== "EINLAGE")) continue;
    const c = calls.get(e.callId) ?? { date: e.date, open: 0 };
    if (e.type === "FORDERUNG") c.date = e.date;
    c.open += (e.type === "FORDERUNG" ? 1 : -1) * cents(Number(e.amount));
    calls.set(e.callId, c);
  }
  const open = [...calls.entries()].filter(([, c]) => c.open > 0).sort((a, b) => +a[1].date - +b[1].date);
  return open[0]?.[0] ?? null;
}

/**
 * Prüft Anteile, die sich zeitlich überschneiden: Summe darf 100 % nicht übersteigen.
 * Liefert den Tag der ersten Überschreitung oder null. Geprüft wird an jedem Beginn einer Beteiligung.
 */
export function shareOverflow(
  partners: (PartnerPeriod & { share: number })[],
): { at: Date | null; total: number } | null {
  const points = [
    null,
    ...partners.map((p) => p.validFrom).filter((d): d is Date => !!d),
  ];
  for (const at of points) {
    const active = partners.filter((p) =>
      at ? activeAt(p, at) : !p.validFrom,
    );
    const total =
      Math.round(active.reduce((s, p) => s + p.share, 0) * 10000) / 10000;
    if (total > 100.0001) return { at, total };
  }
  return null;
}
