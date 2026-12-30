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
}

/**
 * Mahngebühr je Stufe (#128). Verlangt werden darf nur der tatsächliche Aufwand (Porto, Papier);
 * Gerichte erkennen meist 1–3 € an. Die Zahlungserinnerung bleibt kostenlos.
 */
export const DUNNING_FEE: Record<number, number> = { 1: 0, 2: 2.5, 3: 2.5 };

/** Mindestabstand in Tagen zwischen zwei Mahnstufen */
export const DUNNING_MIN_DAYS = 14;

/** Ab wann die nächste Stufe möglich ist; null = sofort (noch keine Mahnung oder Mindestabstand vorbei). */
export function nextDunningFrom(last: Date | null | undefined, now = new Date()): Date | null {
  const from = last ? new Date(last.getTime() + DUNNING_MIN_DAYS * 86_400_000) : null;
  return from && from > now ? from : null;
}

/** Verwendungszweck: Objekt, Einheit, Kostenart und Monat der Sollstellung. */
function purpose(input: DunningInput) {
  const p = input.period;
  const month = `${String(p.getUTCMonth() + 1).padStart(2, "0")}/${p.getUTCFullYear()}`;
  return `${input.propertyName} ${input.unitLabel} ${input.chargeTypeLabel} ${month}`;
}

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
      `Offener Posten (fällig ${date(input.dueDate)}):`,
      `${input.chargeTypeLabel} · ${date(input.period)}: ${money(input.open, "de", input.currency, true)}`,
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
    `${input.chargeTypeLabel} · ${date(input.period)} (fällig ${date(input.dueDate)}): ${money(input.open, "de", input.currency, true)}`,
    ...(input.fee > 0 ? [`Mahngebühr: ${money(input.fee, "de", input.currency, true)}`] : []),
    `Offener Gesamtbetrag: ${money(total, "de", input.currency, true)}`,
  ];
  return [
    `${input.greeting || `Guten Tag ${input.renterName}`},`,
    `für ${input.propertyName} · ${input.unitLabel} ist bei uns folgender Betrag offen:`,
    items.join("\n"),
    "Wir bitten um Ausgleich innerhalb von 14 Tagen" +
      (input.iban ? ` auf das Konto ${input.iban}${input.holder ? ` (${input.holder})` : ""}, Verwendungszweck: ${purpose(input)}` : "") +
      ". Sollten Sie die Zahlung bereits veranlasst haben, betrachten Sie dieses Schreiben bitte als gegenstandslos.",
    `Mit freundlichen Grüßen\n${input.tenantName}`,
  ].join("\n\n");
}
