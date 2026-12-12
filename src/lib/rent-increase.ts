// Mieterhöhung bis zur ortsüblichen Vergleichsmiete mit Zustimmung des Mieters (#155, §§ 558–558b BGB).

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
const addMonths = (d: Date, n: number) => utc(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate());

/**
 * Fristen ab Zugang des Erhöhungsverlangens (§ 558b BGB): Überlegungsfrist bis Ablauf des zweiten
 * Kalendermonats nach Zugang, die neue Miete gilt ab Beginn des dritten Kalendermonats.
 */
export function consentDeadlines(receivedAt: Date): { considerUntil: Date; effectiveFrom: Date } {
  const y = receivedAt.getUTCFullYear();
  const m = receivedAt.getUTCMonth();
  return { considerUntil: utc(y, m + 3, 0), effectiveFrom: utc(y, m + 3, 1) };
}

export type RentStep = { effectiveDate: Date; newRentCold: number };

/** Letzte Änderung der Kaltmiete vor `before`: Vertragsbeginn oder angewandte bzw. zugestimmte Anpassung. */
export function lastRentChange(startDate: Date, steps: RentStep[], before: Date): Date {
  return steps.reduce((last, s) => (s.effectiveDate < before && s.effectiveDate > last ? s.effectiveDate : last), startDate);
}

/** Kaltmiete an einem Tag: letzte Anpassung bis dahin, sonst die Anfangsmiete (null = unbekannt). */
export function rentAt(day: Date, steps: RentStep[], initialRent: number | null): number | null {
  const s = [...steps].filter((x) => x.effectiveDate <= day).sort((a, b) => +b.effectiveDate - +a.effectiveDate)[0];
  return s ? s.newRentCold : initialRent;
}

/**
 * Gesetzliche Grenzen prüfen, null = in Ordnung, sonst Fehlertext:
 * Sperrfrist (Miete zum Wirksamwerden seit 15 Monaten unverändert, § 558 Abs. 1) und Kappungsgrenze
 * (höchstens capPercent % mehr als die Miete drei Jahre vorher, § 558 Abs. 3).
 */
export function checkRentIncrease(o: {
  effectiveDate: Date;
  newRent: number;
  currentRent: number;
  lastChange: Date;
  capBase: number | null;
  capPercent: number;
}): string | null {
  if (!(o.newRent > o.currentRent)) return "Die neue Kaltmiete muss höher sein als die bisherige";
  const lockEnd = addMonths(o.lastChange, 15);
  if (o.effectiveDate < lockEnd) {
    return `Sperrfrist: Die Kaltmiete ist erst ab ${lockEnd.toISOString().slice(0, 10)} seit 15 Monaten unverändert (§ 558 Abs. 1 BGB)`;
  }
  if (o.capBase != null && o.capBase > 0) {
    const max = Math.floor(o.capBase * (100 + o.capPercent)) / 100;
    if (o.newRent > max + 0.005) {
      return `Kappungsgrenze: höchstens ${o.capPercent} % mehr als die Miete vor drei Jahren (${o.capBase.toFixed(2)}), also bis ${max.toFixed(2)} (§ 558 Abs. 3 BGB)`;
    }
  }
  return null;
}

/** Frühestens ein Jahr nach der letzten Erhöhung darf das Verlangen gestellt werden (§ 558 Abs. 1 Satz 2). */
export function requestTooEarly(lastChange: Date, now: Date): Date | null {
  const earliest = addMonths(lastChange, 12);
  return now < earliest ? earliest : null;
}

export type RentIncreaseState = "ENTWURF" | "ANGEFRAGT" | "ZUGESTIMMT" | "ABGELEHNT" | "KEINE_ANTWORT";

/**
 * Angezeigter Status: Zustimmung/Ablehnung wie erfasst; angefragt, sobald Brief oder E-Mail raus sind
 * (oder von Hand so gesetzt); ohne Antwort nach Ablauf der Überlegungsfrist „keine Antwort“.
 */
export function rentIncreaseState(status: string | null, sent: boolean, receivedAt: Date | null, now: Date): RentIncreaseState {
  if (status === "ZUGESTIMMT" || status === "ABGELEHNT") return status;
  if (status !== "ANGEFRAGT" && !sent) return "ENTWURF";
  if (receivedAt && now > consentDeadlines(receivedAt).considerUntil) return "KEINE_ANTWORT";
  return "ANGEFRAGT";
}

/** Text des Erhöhungsverlangens (Textform, § 558a BGB); Absätze als Klartext, für E-Mail und Brief. */
export function rentIncreaseText(o: {
  names: string;
  /** Begrüßung aller Mieter nach Anrede (#170), sonst „Guten Tag names“ */
  greeting?: string;
  unit: string;
  property: string;
  oldRent: string;
  newRent: string;
  reason: string;
}) {
  return {
    subject: `Mieterhöhungsverlangen nach § 558 BGB – ${o.unit}, ${o.property}`,
    paragraphs: [
      `${o.greeting || `Guten Tag ${o.names}`},`,
      `für die von Ihnen gemietete Einheit ${o.unit} (${o.property}) beträgt die Nettokaltmiete derzeit ${o.oldRent} monatlich. ` +
        `Wir bitten Sie, einer Erhöhung der Nettokaltmiete auf ${o.newRent} monatlich nach § 558 BGB zuzustimmen.`,
      `Begründung: ${o.reason}`,
      "Die erhöhte Miete ist ab Beginn des dritten Kalendermonats nach Zugang dieses Schreibens zu zahlen. " +
        "Bitte teilen Sie uns Ihre Zustimmung bis zum Ablauf des zweiten Kalendermonats nach Zugang mit (§ 558b BGB). " +
        "Die Vorauszahlungen auf die Betriebskosten bleiben unverändert.",
      "Mit freundlichen Grüßen",
    ],
  };
}
