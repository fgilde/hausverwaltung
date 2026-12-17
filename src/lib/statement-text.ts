import type { Currency } from "@/lib/currency";
import { money } from "@/lib/format";
import { renderTemplate } from "@/lib/template";

// Zahlungstext der Einzelabrechnung (#122): Frist, Bankverbindung, Verwendungszweck. Je Mandant
// überschreibbar (Einstellungen), getrennt für Nachzahlung und Guthaben, mit {{platzhaltern}}.

export const STATEMENT_PLACEHOLDERS = ["saldo", "frist", "konto", "iban", "kontoinhaber", "verwendungszweck", "neue_vorauszahlung"];

export const DEFAULT_TEXT_DUE =
  "Bitte überweisen Sie die Nachzahlung von {{saldo}} bis zum {{frist}}{{konto}}, Verwendungszweck: {{verwendungszweck}}.";
export const DEFAULT_TEXT_CREDIT =
  "Das Guthaben von {{saldo}} überweisen wir Ihnen bis zum {{frist}} auf Ihr Konto oder verrechnen es mit der nächsten Mietzahlung, wenn Sie uns nichts anderes mitteilen.";

/** Tage bis zur Fälligkeit ab Abrechnungsdatum. */
const PAYMENT_DAYS = 30;

export function statementPaymentText(s: {
  balance: number; // >0 Guthaben, <0 Nachzahlung
  allocated: number;
  /** aktive Monate im Abrechnungszeitraum (Grundlage der neuen Vorauszahlung), Standard 12 */
  monthsActive?: number;
  date: Date;
  iban?: string | null;
  holder?: string | null;
  purpose: string;
  currency?: Currency;
  textDue?: string | null;
  textCredit?: string | null;
}): string {
  if (Math.abs(s.balance) < 0.005) return "";
  const fmt = (n: number) => money(n, "de", s.currency, true);
  const due = new Date(s.date.getTime() + PAYMENT_DAYS * 86_400_000);
  const ctx: Record<string, string> = {
    saldo: fmt(Math.abs(s.balance)),
    frist: due.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }),
    konto: s.iban ? ` auf das Konto ${s.iban}${s.holder ? ` (${s.holder})` : ""}` : "",
    iban: s.iban ?? "",
    kontoinhaber: s.holder ?? "",
    verwendungszweck: s.purpose,
    // Anpassung der Vorauszahlung (§ 560 Abs. 4 BGB): Kosten je aktivem Monat, auf volle Euro aufgerundet
    neue_vorauszahlung: fmt(Math.ceil(s.allocated / (s.monthsActive && s.monthsActive > 0 ? s.monthsActive : 12) - 1e-9)),
  };
  const tpl = s.balance < 0 ? s.textDue || DEFAULT_TEXT_DUE : s.textCredit || DEFAULT_TEXT_CREDIT;
  return renderTemplate(tpl, ctx).trim();
}
