import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import path from "node:path";

export class UrlFetchError extends Error {}

// Interne Netze (SSRF-Schutz, #148): Loopback, privat, Link-Local, CGNAT, Multicast, reserviert
const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(a, p, "ipv6");

/** true, wenn die IP in einem internen Netz liegt (auch IPv4 in IPv6 wie ::ffff:127.0.0.1). */
export function isInternalIp(ip: string): boolean {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (mapped) return blocked.check(mapped, "ipv4");
  const v = net.isIP(ip);
  return v === 4 ? blocked.check(ip, "ipv4") : v === 6 ? blocked.check(ip, "ipv6") : true;
}

/** Interne Adressen per Env freigeben, z. B. Download vom NAS im Heimnetz. */
const allowInternal = () => process.env.HAVEWA_UPLOAD_URL_ALLOW_PRIVATE === "1";

// DNS-Auflösung beim Verbinden prüfen (kein Umweg über DNS-Rebinding zwischen Prüfung und Verbindung)
function guardedLookup(allow: boolean): net.LookupFunction {
  return ((host: string, opts: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
    dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const bad = allow ? undefined : addrs.find((a) => isInternalIp(a.address));
      if (bad) return cb(new UrlFetchError(`Interne Adresse nicht erlaubt (${host} → ${bad.address})`));
      if (opts.all) cb(null, addrs);
      else cb(null, addrs[0].address, addrs[0].family);
    });
  }) as unknown as net.LookupFunction;
}

function fileName(u: URL, disposition: string | undefined): string {
  const star = disposition?.match(/filename\*=(?:UTF-8'')?([^;]+)/i)?.[1];
  const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
  const raw = star ? decodeURIComponent(star.trim().replace(/^"|"$/g, "")) : plain?.trim();
  return path.basename(raw || decodeURIComponent(u.pathname)) || "download";
}

/**
 * Datei per URL laden (#148, upload_document {url}): nur http(s), höchstens maxBytes, 60 s, bis 5
 * Weiterleitungen. Interne Adressen sind gesperrt (auch nach Weiterleitung und DNS-Auflösung), außer
 * HAVEWA_UPLOAD_URL_ALLOW_PRIVATE=1.
 */
export async function fetchUrl(
  raw: string,
  maxBytes: number,
  o: { allowInternal?: boolean; timeoutMs?: number } = {},
): Promise<{ data: Buffer; mime: string | null; name: string }> {
  const allow = o.allowInternal ?? allowInternal();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlFetchError("Ungültige URL");
  }
  for (let hop = 0; hop <= 5; hop++) {
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new UrlFetchError("Nur http- und https-URLs");
    if (url.username || url.password) throw new UrlFetchError("Zugangsdaten in der URL werden nicht unterstützt");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && !allow && isInternalIp(host)) throw new UrlFetchError(`Interne Adresse nicht erlaubt (${host})`);
    const res = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const req = (url.protocol === "https:" ? https : http).get(url, { lookup: guardedLookup(allow), timeout: o.timeoutMs ?? 60_000 }, resolve);
      req.on("timeout", () => req.destroy(new UrlFetchError("Zeitüberschreitung beim Laden der URL")));
      req.on("error", reject);
    }).catch((e) => {
      throw e instanceof UrlFetchError ? e : new UrlFetchError(`URL nicht erreichbar: ${(e as Error).message}`);
    });
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new UrlFetchError(`URL liefert HTTP ${status}`);
    }
    if (Number(res.headers["content-length"] ?? 0) > maxBytes) {
      res.destroy();
      throw new UrlFetchError(`Datei zu groß (max. ${Math.round(maxBytes / 1_048_576)} MB)`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of res) {
      size += (c as Buffer).length;
      if (size > maxBytes) {
        res.destroy();
        throw new UrlFetchError(`Datei zu groß (max. ${Math.round(maxBytes / 1_048_576)} MB)`);
      }
      chunks.push(c as Buffer);
    }
    const mime = res.headers["content-type"]?.split(";")[0].trim() || null;
    return { data: Buffer.concat(chunks), mime, name: fileName(url, res.headers["content-disposition"]) };
  }
  throw new UrlFetchError("Zu viele Weiterleitungen");
}
