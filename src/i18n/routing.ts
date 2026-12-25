import { defineRouting } from "next-intl/routing";

const locales = ["de", "en", "pt-BR", "uk"] as const;
type AppLocale = (typeof locales)[number];

/**
 * Standardsprache der Instanz aus HAVEWA_DEFAULT_LOCALE (de, en, pt-BR, uk); sonst Deutsch.
 * Wird zur Laufzeit gelesen (Middleware, Server), im Client-Bundle ist sie undefiniert:
 * dort zählen nur die Sprachliste und die Sprache aus der URL.
 */
export function resolveDefaultLocale(value: string | undefined): AppLocale {
  const v = value?.trim();
  return (locales as readonly string[]).includes(v ?? "") ? (v as AppLocale) : "de";
}

export const routing = defineRouting({
  locales,
  defaultLocale: resolveDefaultLocale(process.env.HAVEWA_DEFAULT_LOCALE),
});

// Anzeigename je Sprache, in der jeweiligen Sprache selbst.
export const localeLabels: Record<AppLocale, string> = {
  de: "Deutsch",
  en: "English",
  "pt-BR": "Português (Brasil)",
  uk: "Українська",
};
