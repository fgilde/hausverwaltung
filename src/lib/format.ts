// UI-Sprache → BCP-47-Locale für Intl. "de"/"en" sind historisch kurz,
// alle weiteren Sprachen (z. B. "pt-BR", "uk") sind bereits gültige Tags.
export function intlLocale(locale: string): string {
  return locale === "de" ? "de-DE" : locale === "en" ? "en-US" : locale;
}

// Währungs-Default-Locale für Intl, unabhängig von UI-Sprache.
// CZK/CHF/UAH sind regionalspezifisch genug, dass die Defaults der UI (de-DE/en-US) sie
// falsch formatierten.
const CURRENCY_LOCALE: Record<string, string> = {
  CZK: "cs-CZ",
  CHF: "de-CH",
  UAH: "uk-UA",
};

export function money(value: number | string, locale = "de", currency = "EUR", pdf = false) {
  const n = typeof value === "string" ? Number(value) : value;
  return new Intl.NumberFormat(CURRENCY_LOCALE[currency] ?? intlLocale(locale), {
    style: "currency",
    currency,
    // Ukrainische Locale-Daten schreiben Euro sonst als "EUR" statt "€".
    ...(locale === "uk" ? { currencyDisplay: "narrowSymbol" as const } : {}),
    // The WinAnsi PDF generator cannot encode non-ASCII symbols/separators,
    // so non-EUR ledgers print the ISO code instead of the symbol.
    ...(pdf && currency !== "EUR" ? { currencyDisplay: "code" as const } : {}),
  }).format(n);
}

// Dezimalzahl lokalisiert, bis 4 Nachkommastellen (z. B. MEA 53,9, #40).
export function decimal(value: number | null | undefined, locale = "de") {
  if (value == null) return "—";
  return new Intl.NumberFormat(intlLocale(locale), { maximumFractionDigits: 4 }).format(value);
}

// Datumsformat. `fmt` akzeptiert die UI-Sprache ("de"/"en"/"pt-BR"/"uk"), eine
// BCP-47-Locale ("de-DE", "en-GB", "en-US") oder "iso" (YYYY-MM-DD). Das erlaubt
// ein vom UI unabhängiges Datumsformat (Mandanten-Einstellung, siehe getDateLocale).
export function date(value: Date | string | null | undefined, fmt = "de") {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (fmt === "iso") return d.toISOString().slice(0, 10);
  const locale = intlLocale(fmt);
  return new Intl.DateTimeFormat(locale).format(d);
}

// Datum + Uhrzeit (z. B. E-Mail-Verlauf). Server läuft in UTC, daher feste
// Zeitzone. ponytail: Europe/Berlin fest, Mandanten-Zeitzone wenn gebraucht.
export function dateTime(value: Date | string | null | undefined, fmt = "de") {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  const tz = "Europe/Berlin";
  if (fmt === "iso") {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
        .formatToParts(d).map((x) => [x.type, x.value]),
    );
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
  }
  const locale = intlLocale(fmt);
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short", timeZone: tz }).format(d);
}

/** Datum + Uhrzeit aus einem datetime-local-Feld: wie eingegeben (naiv als UTC gespeichert, wie Termine). */
export function wallTime(value: Date | string | null | undefined, fmt = "de") {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat(intlLocale(fmt === "iso" ? "de" : fmt), { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }).format(d);
}

/** Kurze Wochentagsnamen in der UI-Sprache, Montag zuerst (Kalenderkopf). */
export function weekdayNames(locale = "de"): string[] {
  const f = new Intl.DateTimeFormat(intlLocale(locale), { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i)))); // 1.1.2024 = Montag
}
