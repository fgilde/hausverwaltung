// Pingen API v2 (#58): Briefe hochladen, drucken und versenden lassen.
// Doku: https://api.pingen.com/documentation — Ablauf: Token (client_credentials),
// Upload-URL holen, PDF per PUT hochladen, Brief anlegen (auto_send). Die Anschrift
// liest Pingen aus dem Adressfeld des PDFs (address_position "left").

export type PingenConfig = { clientId: string; clientSecret: string; orgId?: string | null; staging?: boolean };
export type PingenOptions = { color?: boolean; duplex?: boolean; product?: "cheap" | "fast" | "registered" };

// PINGEN_BASE_URL: eigener Server statt Pingen (lokale Tests), für API und Anmeldung
const hosts = (staging?: boolean) =>
  process.env.PINGEN_BASE_URL
    ? { api: process.env.PINGEN_BASE_URL, id: process.env.PINGEN_BASE_URL }
    : staging
    ? { api: "https://api-staging.pingen.com", id: "https://identity-staging.pingen.com" }
    : { api: "https://api.pingen.com", id: "https://identity.pingen.com" };

async function check(res: Response, what: string) {
  if (res.ok) return res;
  const text = await res.text().catch(() => "");
  let detail = text.slice(0, 300);
  try {
    const j = JSON.parse(text);
    detail = j.errors?.[0]?.detail || j.errors?.[0]?.title || j.error_description || j.message || detail;
  } catch {}
  throw new Error(`Pingen ${what}: ${res.status} ${detail}`.trim());
}

async function token(cfg: PingenConfig): Promise<string> {
  const res = await fetch(`${hosts(cfg.staging).id}/auth/access-tokens`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      scope: "letter organisation_read",
    }),
  });
  return ((await (await check(res, "Anmeldung")).json()) as { access_token: string }).access_token;
}

async function api<T>(cfg: PingenConfig, tok: string, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(hosts(cfg.staging).api + path, {
    method,
    headers: {
      Authorization: `Bearer ${tok}`,
      Accept: "application/vnd.api+json",
      ...(body ? { "Content-Type": "application/vnd.api+json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return (await (await check(res, `${method} ${path.split("?")[0]}`)).json()) as T;
}

type Org = { data: { id: string; attributes: { name?: string } }[] };

/** Organisation des Kontos: konfigurierte ID oder die erste. */
async function org(cfg: PingenConfig, tok: string): Promise<{ id: string; name: string }> {
  const orgs = await api<Org>(cfg, tok, "GET", "/organisations");
  const o = cfg.orgId ? orgs.data.find((x) => x.id === cfg.orgId) : orgs.data[0];
  if (!o) throw new Error(cfg.orgId ? "Pingen: Organisation nicht gefunden" : "Pingen: keine Organisation im Konto");
  return { id: o.id, name: o.attributes?.name ?? o.id };
}

/** Zugang prüfen; liefert die Organisation (für die Einstellungen). */
export async function pingenPing(cfg: PingenConfig) {
  return org(cfg, await token(cfg));
}

/** Body für „Brief anlegen“ (JSON:API). */
export function pingenLetterBody(file: { url: string; signature: string; name: string }, o: PingenOptions) {
  return {
    data: {
      type: "letters",
      attributes: {
        file_original_name: file.name,
        file_url: file.url,
        file_url_signature: file.signature,
        address_position: "left",
        auto_send: true,
        delivery_product: o.product ?? "cheap",
        print_mode: o.duplex ? "duplex" : "simplex",
        print_spectrum: o.color ? "color" : "grayscale",
      },
    },
  };
}

type LetterRes = {
  data: {
    id: string;
    attributes: { status?: string; price_value?: number | null; price_currency?: string | null; file_pages?: number | null; tracking_number?: string | null };
  };
};

/** Land für den Preisrechner aus der Anschrift: Zeile nach „PLZ Ort“, sonst Deutschland. */
const COUNTRIES: Record<string, string> = {
  DEUTSCHLAND: "DE", GERMANY: "DE", "ÖSTERREICH": "AT", OESTERREICH: "AT", AUSTRIA: "AT", SCHWEIZ: "CH", SWITZERLAND: "CH",
  LIECHTENSTEIN: "LI", LUXEMBURG: "LU", LUXEMBOURG: "LU", NIEDERLANDE: "NL", NETHERLANDS: "NL", BELGIEN: "BE", BELGIUM: "BE",
  FRANKREICH: "FR", FRANCE: "FR", ITALIEN: "IT", ITALY: "IT", SPANIEN: "ES", SPAIN: "ES", POLEN: "PL", POLAND: "PL",
  "DÄNEMARK": "DK", DENMARK: "DK", TSCHECHIEN: "CZ", "CZECH REPUBLIC": "CZ", PORTUGAL: "PT", BRASILIEN: "BR", BRAZIL: "BR",
};
export function letterCountry(recipient: string[]): string {
  const lines = recipient.map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l) => /^(?:[A-Z]{1,2}-)?\d{4,5}\s+\S/.test(l));
  const next = i >= 0 ? (lines[i + 1] ?? "").toUpperCase() : "";
  if (!next) return "DE";
  if (/^[A-Z]{2}$/.test(next)) return next;
  return COUNTRIES[next] ?? "DE";
}

/** Body für den Preisrechner: je Seite ein Papiertyp. */
export function pingenPriceBody(country: string, pages: number, o: PingenOptions) {
  return {
    data: {
      type: "letter_price_calculator",
      attributes: {
        country,
        paper_types: Array.from({ length: Math.max(1, pages) }, () => "normal"),
        print_mode: o.duplex ? "duplex" : "simplex",
        print_spectrum: o.color ? "color" : "grayscale",
        delivery_product: o.product ?? "cheap",
      },
    },
  };
}

export type PingenPrice = { total: number; currency: string; letters: number; pages: number[] };

/** Preis vor dem Versand: je Brief Land und Seitenzahl; gleiche Kombinationen nur einmal anfragen. */
export async function pingenPrice(cfg: PingenConfig, items: { country: string; pages: number }[], o: PingenOptions): Promise<PingenPrice> {
  const tok = await token(cfg);
  const { id: orgId } = await org(cfg, tok);
  const cache = new Map<string, { price: number; currency: string }>();
  let total = 0;
  let currency = "";
  for (const it of items) {
    const key = `${it.country}|${it.pages}`;
    let p = cache.get(key);
    if (!p) {
      const res = await api<{ data: { attributes: { price: number; currency: string } } }>(
        cfg, tok, "POST", `/organisations/${orgId}/deliveries/letters/price-calculator`, pingenPriceBody(it.country, it.pages, o),
      );
      p = { price: Number(res.data.attributes.price), currency: res.data.attributes.currency };
      cache.set(key, p);
    }
    total += p.price;
    currency ||= p.currency;
  }
  return { total: Math.round(total * 100) / 100, currency, letters: items.length, pages: items.map((i) => i.pages) };
}

/** Brief hochladen und versenden. Liefert Pingen-Brief-ID, Organisation und Status. */
export async function pingenSend(cfg: PingenConfig, pdf: Buffer, fileName: string, o: PingenOptions) {
  const tok = await token(cfg);
  const { id: orgId } = await org(cfg, tok);
  const up = await api<{ data: { attributes: { url: string; url_signature: string } } }>(cfg, tok, "GET", "/file-upload");
  // Upload direkt in den Speicher von Pingen: roher PUT, ohne Authorization
  await check(await fetch(up.data.attributes.url, { method: "PUT", body: new Uint8Array(pdf) }), "Upload");
  const body = pingenLetterBody({ url: up.data.attributes.url, signature: up.data.attributes.url_signature, name: fileName }, o);
  const res = await api<LetterRes>(cfg, tok, "POST", `/organisations/${orgId}/deliveries/letters`, body);
  return { id: res.data.id, orgId, status: res.data.attributes?.status ?? "validating" };
}

export type PingenLetterInfo = { status: string; price: number | null; currency: string | null; pages: number | null; tracking: string | null };

/** Stand eines Briefs: Status, tatsächlicher Preis, Seiten, Sendungsnummer (soweit Pingen sie schon kennt). */
export async function pingenLetter(cfg: PingenConfig, letterId: string): Promise<PingenLetterInfo> {
  const tok = await token(cfg);
  const { id: orgId } = await org(cfg, tok);
  const a = (await api<LetterRes>(cfg, tok, "GET", `/organisations/${orgId}/deliveries/letters/${letterId}`)).data.attributes ?? {};
  return {
    status: a.status ?? "",
    price: a.price_value === null || a.price_value === undefined ? null : Number(a.price_value),
    currency: a.price_currency ?? null,
    pages: a.file_pages ?? null,
    tracking: a.tracking_number || null,
  };
}

type LetterEvents = { data: { id: string; attributes: { code?: string; location?: string | null; has_image?: boolean; emitted_at?: string } }[] };

export type PingenDelivery = { at: Date; place: string | null; image: Buffer | null };

/**
 * Zustellung eines Briefs aus den Ereignissen (Code „delivered“), mit withImage samt dem Bild dazu,
 * falls Pingen eines hat. null = noch nicht zugestellt.
 */
export async function pingenDelivery(cfg: PingenConfig, letterId: string, withImage: boolean): Promise<PingenDelivery | null> {
  const tok = await token(cfg);
  const { id: orgId } = await org(cfg, tok);
  const base = `/organisations/${orgId}/deliveries/letters/${letterId}/events`;
  const events = (await api<LetterEvents>(cfg, tok, "GET", `${base}?page[limit]=100`)).data.filter((e) => e.attributes.code === "delivered" && !Number.isNaN(Date.parse(e.attributes.emitted_at ?? "")));
  const e = events.find((x) => x.attributes.has_image) ?? events[0];
  if (!e) return null;
  let image: Buffer | null = null;
  if (withImage && e.attributes.has_image) {
    // Antwort ist eine Weiterleitung auf den Speicher; ein fehlendes Bild darf das Zustelldatum nicht verhindern
    const res = await fetch(`${hosts(cfg.staging).api}${base}/${e.id}/image`, { headers: { Authorization: `Bearer ${tok}` } }).catch(() => null);
    if (res?.ok) image = Buffer.from(await res.arrayBuffer());
  }
  return { at: new Date(e.attributes.emitted_at!), place: e.attributes.location || null, image };
}

// Pingen liefert den Status als freien Text (keine vollständige Liste laut Doku).
const PINGEN_FAILED = ["cancelled", "cancelled_expired", "expired", "invalid", "rejected", "undeliverable", "unprintable"];

/** Pingen-Status → HaVeWa-Briefstatus. Unbekanntes = noch in Bearbeitung. */
export function mapPingenStatus(s: string): "EINGEREICHT" | "VERSENDET" | "ZUGESTELLT" | "FEHLER" {
  if (s === "sent") return "VERSENDET";
  if (s === "delivered") return "ZUGESTELLT";
  if (PINGEN_FAILED.includes(s)) return "FEHLER";
  return "EINGEREICHT";
}
