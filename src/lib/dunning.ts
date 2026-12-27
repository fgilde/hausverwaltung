import type { Currency } from "@/lib/currency";
import { money, date } from "@/lib/format";

export interface DunningInput {
  level: number;
  propertyName: string;
  unitLabel: string;
  renterName: string;
  /** Begrüßung aller Mieter nach Anrede (#170), sonst „Guten Tag renterName“ */
  greeting?: string;
  tenantName: string; // Vermieter/Verwaltung (Mandant)
  tenantContact?: string[]; // Telefon/E-Mail der Verwaltung (#76)
  chargeTypeLabel: string;
  period: Date;
  dueDate: Date;
  open: number; // offener Betrag
  currency?: Currency;
  fee: number; // Mahngebühr
  iban?: string | null; // Bankverbindung für die Zahlung (#128)
  holder?: string | null;
  /** mehrere offene Posten in einem Schreiben; ohne Angabe nur der eine oben */
  items?: DunningItem[];
}

export interface DunningItem {
  chargeTypeLabel: string;
  period: Date;
  dueDate: Date;
  open: number;
}

/**
 * Mahngebühr je Stufe (#128). Verlangt werden darf nur der tatsächliche Aufwand (Porto, Papier);
 * Gerichte erkennen meist 1–3 € an. Die Zahlungserinnerung bleibt kostenlos.
 */
export const DUNNING_FEE: Record<number, number> = { 1: 0, 2: 2.5, 3: 2.5 };

/** Verwendungszweck: Objekt, Einheit, Kostenart und Monat der Sollstellung. */
function purpose(input: DunningInput) {
  if ((input.items?.length ?? 0) > 1) return `${input.propertyName} ${input.unitLabel}`;
  const p = input.period;
  const month = `${String(p.getUTCMonth() + 1).padStart(2, "0")}/${p.getUTCFullYear()}`;
  return `${input.propertyName} ${input.unitLabel} ${input.chargeTypeLabel} ${month}`;
}

const itemLines = (input: DunningInput) =>
  (input.items ?? [input]).map((i) => `${i.chargeTypeLabel} · ${date(i.period)} (fällig ${date(i.dueDate)}): ${money(i.open, "de", input.currency, true)}`);

/**
 * Titel + Textzeilen einer Mahnung / Zahlungserinnerung. Reine Funktion, damit
 * der Inhalt testbar ist; PDF-Route und E-Mail-Entwurf bauen daraus simplePdf.
 * Ab Stufe 2 „N. Mahnung", Stufe 1 „Zahlungserinnerung".
 */
export function dunningDocument(input: DunningInput): { title: string; lines: string[] } {
  const total = input.open + input.fee;
  const title = input.level >= 2 ? `${input.level}. Mahnung` : "Zahlungserinnerung";
  return {
    title,
    lines: [
      input.renterName,
      "",
      `${input.propertyName} · ${input.unitLabel}`,
      "",
      ...((input.items?.length ?? 0) > 1
        ? ["Offene Posten:", ...itemLines(input)]
        : [
            `Offener Posten (fällig ${date(input.dueDate)}):`,
            `${input.chargeTypeLabel} · ${date(input.period)}: ${money(input.open, "de", input.currency, true)}`,
          ]),
      ...(input.fee > 0 ? [`Mahngebühr: ${money(input.fee, "de", input.currency, true)}`] : []),
      `Offener Gesamtbetrag: ${money(total, "de", input.currency, true)}`,
      "",
      "Wir bitten um Ausgleich innerhalb von 14 Tagen.",
      "",
      "Mit freundlichen Grüßen",
      input.tenantName,
      ...(input.tenantContact ?? []),
    ],
  };
}

/**
 * Brieftext einer Mahnung für den Postversand (#78): Anrede, offener Posten,
 * Zahlungsaufforderung, Gruß. Absätze durch Leerzeilen, Betreff = Titel.
 */
export function dunningLetterBody(input: DunningInput): string {
  const total = input.open + input.fee;
  const items = [
    ...itemLines(input),
    ...(input.fee > 0 ? [`Mahngebühr: ${money(input.fee, "de", input.currency, true)}`] : []),
    `Offener Gesamtbetrag: ${money(total, "de", input.currency, true)}`,
  ];
  return [
    `${input.greeting || `Guten Tag ${input.renterName}`},`,
    `für ${input.propertyName} · ${input.unitLabel} ${(input.items?.length ?? 0) > 1 ? "sind bei uns folgende Beträge" : "ist bei uns folgender Betrag"} offen:`,
    items.join("\n"),
    "Wir bitten um Ausgleich innerhalb von 14 Tagen" +
      (input.iban ? ` auf das Konto ${input.iban}${input.holder ? ` (${input.holder})` : ""}, Verwendungszweck: ${purpose(input)}` : "") +
      ". Sollten Sie die Zahlung bereits veranlasst haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.",
    `Mit freundlichen Grüßen\n${input.tenantName}`,
  ].join("\n\n");
}

const DAY = 86_400_000;
/** Mindestabstand zwischen zwei Mahnstufen in Tagen. */
export const DUNNING_MIN_DAYS = 14;

interface ArrearsCharge {
  amount: number;
  paid: number;
  dueDate: Date;
  dunnings: { level: number; date: Date; fee: number }[];
}

/** Überfällige Posten eines Mieters: Summe, ältester Verzug, erreichte Mahnstufe und Frist bis zur nächsten. */
export function arrears<T extends ArrearsCharge>(charges: T[], now: Date) {
  const items = charges
    .map((c) => ({ ...c, open: Math.round((c.amount - c.paid) * 100) / 100 }))
    .filter((c) => c.open > 0 && c.dueDate < now)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  if (!items.length) return null;
  const notices = items.flatMap((c) => c.dunnings);
  const last = notices.length ? new Date(Math.max(...notices.map((n) => n.date.getTime()))) : null;
  const level = Math.max(0, ...notices.map((n) => n.level));
  const since = items[0].dueDate;
  const ago = last ? Math.floor((now.getTime() - last.getTime()) / DAY) : null;
  return {
    items,
    sum: Math.round(items.reduce((s, c) => s + c.open, 0) * 100) / 100,
    since,
    days: Math.floor((now.getTime() - since.getTime()) / DAY),
    level,
    last,
    ago,
    /** Tage, bis die nächste Stufe möglich ist */
    wait: ago == null ? 0 : Math.max(0, DUNNING_MIN_DAYS - ago),
    nextLevel: Math.min(level + 1, 3),
  };
}

/** Posten des letzten Schreibens: alle mit einer Mahnung vom selben Zeitpunkt. Ohne Mahnung alle Posten. */
export function lastNotice<T extends ArrearsCharge>(items: T[], last: Date | null) {
  if (!last) return { items, level: 1, fee: 0 };
  const at = (c: T) => c.dunnings.find((n) => n.date.getTime() === last.getTime());
  const hit = items.filter(at);
  return { items: hit, level: Math.max(...hit.map((c) => at(c)!.level)), fee: hit.reduce((s, c) => s + at(c)!.fee, 0) };
}
