import { afterEach, describe, expect, it, vi } from "vitest";
import { letterCountry, pingenLetter, pingenPrice, pingenPriceBody } from "./pingen";

const cfg = { clientId: "id", clientSecret: "secret" };

/** fetch-Attrappe: Token, Organisation, dann je Aufruf die Antwort aus answer(). */
function mockFetch(answer: (url: string, body: unknown) => unknown) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init?.body;
    calls.push({ url, body });
    const json = url.endsWith("/auth/access-tokens")
      ? { access_token: "tok" }
      : url.endsWith("/organisations")
        ? { data: [{ id: "org1", attributes: { name: "Beispiel GbR" } }] }
        : answer(url, body);
    return new Response(JSON.stringify(json), { status: 200 });
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Pingen-Kosten", () => {
  it("Land aus der Anschrift", () => {
    expect(letterCountry(["Erika Muster", "Ahornweg 7", "12345 Musterstadt"])).toBe("DE");
    expect(letterCountry(["Erika Muster", "Hauptstr. 1", "1010 Wien", "Österreich"])).toBe("AT");
    expect(letterCountry(["Erika Muster", "Rue 1", "75001 Paris", "FR"])).toBe("FR");
    expect(letterCountry(["Erika Muster", "Weg 1", "12345 Ort", "Atlantis"])).toBe("DE");
  });

  it("Preisrechner-Body: je Seite ein Papiertyp", () => {
    const b = pingenPriceBody("DE", 3, { color: true, duplex: true, product: "registered" });
    expect(b.data.type).toBe("letter_price_calculator");
    expect(b.data.attributes).toEqual({
      country: "DE", paper_types: ["normal", "normal", "normal"], print_mode: "duplex", print_spectrum: "color", delivery_product: "registered",
    });
    expect(pingenPriceBody("DE", 0, {}).data.attributes).toMatchObject({ paper_types: ["normal"], print_mode: "simplex", print_spectrum: "grayscale", delivery_product: "cheap" });
  });

  it("summiert, gleiche Seiten/Land nur einmal angefragt", async () => {
    const calls = mockFetch((_u, body) => {
      const pages = (body as { data: { attributes: { paper_types: string[] } } }).data.attributes.paper_types.length;
      return { data: { attributes: { price: pages === 1 ? 0.95 : 1.1, currency: "EUR" } } };
    });
    const p = await pingenPrice(cfg, [{ country: "DE", pages: 1 }, { country: "DE", pages: 1 }, { country: "DE", pages: 2 }], {});
    expect(p).toEqual({ total: 3, currency: "EUR", letters: 3, pages: [1, 1, 2] });
    const priced = calls.filter((c) => c.url.includes("/price-calculator"));
    expect(priced).toHaveLength(2);
    expect(priced[0].url).toBe("https://api.pingen.com/organisations/org1/deliveries/letters/price-calculator");
  });

  it("Brief: Preis, Seiten, Sendungsnummer", async () => {
    mockFetch(() => ({ data: { id: "L1", attributes: { status: "sent", price_value: 4.2, price_currency: "EUR", file_pages: 2, tracking_number: "RR123" } } }));
    expect(await pingenLetter(cfg, "L1")).toEqual({ status: "sent", price: 4.2, currency: "EUR", pages: 2, tracking: "RR123" });
    mockFetch(() => ({ data: { id: "L1", attributes: { status: "validating", price_value: null } } }));
    expect(await pingenLetter(cfg, "L1")).toEqual({ status: "validating", price: null, currency: null, pages: null, tracking: null });
  });
});
