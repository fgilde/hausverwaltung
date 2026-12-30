import { afterEach, describe, expect, it, vi } from "vitest";
import { pingenDelivery } from "./pingen";

const cfg = { clientId: "id", clientSecret: "secret" };
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]);
const event = (id: string, code: string, has_image: boolean) => ({ id, attributes: { code, has_image, location: "12345 Musterstadt, DE", emitted_at: "2026-12-19T09:42:48+0100" } });

function mock(events: unknown[], image = () => new Response(png, { status: 200 })) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    if (url.endsWith("/image")) return image();
    const json = url.endsWith("/auth/access-tokens") ? { access_token: "tok" } : url.endsWith("/organisations") ? { data: [{ id: "org1", attributes: {} }] } : { data: events };
    return new Response(JSON.stringify(json), { status: 200 });
  }));
  return urls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Pingen-Zustellung", () => {
  it("ohne Ereignis „delivered“ nicht zugestellt, auch bei Rückläufer mit Bild", async () => {
    mock([event("e1", "sent", false), event("e2", "undeliverable", true)]);
    expect(await pingenDelivery(cfg, "L1", true)).toBeNull();
  });

  it("Zeitpunkt, Ort und Bild; bevorzugt das Ereignis mit Bild", async () => {
    const urls = mock([event("e1", "delivered", false), event("e2", "delivered", true)]);
    const d = await pingenDelivery(cfg, "L1", true);
    expect(d).toMatchObject({ at: new Date("2026-12-19T08:42:48Z"), place: "12345 Musterstadt, DE" });
    expect(d?.image?.equals(png)).toBe(true);
    expect(urls.at(-1)).toBe("https://api.pingen.com/organisations/org1/deliveries/letters/L1/events/e2/image");
  });

  it("Bild nur auf Wunsch; ein fehlendes Bild verhindert das Datum nicht", async () => {
    const urls = mock([event("e2", "delivered", true)]);
    expect((await pingenDelivery(cfg, "L1", false))?.image).toBeNull();
    expect(urls.some((u) => u.endsWith("/image"))).toBe(false);
    mock([event("e2", "delivered", true)], () => new Response("", { status: 404 }));
    expect(await pingenDelivery(cfg, "L1", true)).toMatchObject({ place: "12345 Musterstadt, DE", image: null });
  });
});
