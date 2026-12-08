import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { fetchUrl, isInternalIp, UrlFetchError } from "./url-fetch";

let server: http.Server;
let base = "";
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/doc") {
      res.writeHead(200, { "content-type": "application/pdf; charset=binary", "content-disposition": 'attachment; filename="Teilungserklärung.pdf"' });
      return res.end("%PDF-1.4 test");
    }
    if (req.url === "/redirect") return res.writeHead(302, { location: "/doc" }).end();
    if (req.url === "/big") return res.writeHead(200).end(Buffer.alloc(2000));
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("isInternalIp (#148)", () => {
  it("interne und öffentliche Adressen", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.178.24", "172.20.0.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"]) {
      expect(isInternalIp(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) expect(isInternalIp(ip), ip).toBe(false);
  });
});

describe("fetchUrl (#148)", () => {
  it("interne Adresse gesperrt, auch über den Hostnamen", async () => {
    await expect(fetchUrl(`${base}/doc`, 1000, { allowInternal: false })).rejects.toThrow(/Interne Adresse/);
    await expect(fetchUrl(base.replace("127.0.0.1", "localhost") + "/doc", 1000, { allowInternal: false })).rejects.toThrow(UrlFetchError);
  });

  it("nur http(s)", async () => {
    await expect(fetchUrl("ftp://example.org/x.pdf", 1000)).rejects.toThrow(/http/);
    await expect(fetchUrl("kein link", 1000)).rejects.toThrow(/Ungültige URL/);
  });

  it("lädt mit Name und MIME aus der Antwort, folgt Weiterleitungen", async () => {
    const r = await fetchUrl(`${base}/redirect`, 1000, { allowInternal: true });
    expect(r).toMatchObject({ mime: "application/pdf", name: "Teilungserklärung.pdf" });
    expect(r.data.toString()).toBe("%PDF-1.4 test");
  });

  it("Größenlimit und HTTP-Fehler", async () => {
    await expect(fetchUrl(`${base}/big`, 1000, { allowInternal: true })).rejects.toThrow(/zu groß/);
    await expect(fetchUrl(`${base}/fehlt`, 1000, { allowInternal: true })).rejects.toThrow(/HTTP 404/);
  });
});
