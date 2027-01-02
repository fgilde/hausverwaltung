import { isIPv4, isIPv6 } from "node:net";

/** Private Adresse (RFC 1918, fc00::/7, fe80::/10). Loopback zählt nicht: so sieht jede Anfrage hinter einem Proxy aus, der die Adresse nicht weitergibt. */
export function isPrivateIp(address: string): boolean {
  const ip = address.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return isIPv6(ip) && /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/i.test(ip);
}

/** Anfrage aus dem eigenen Netz. Im Zweifel nein: jede öffentliche Adresse in der Kette und jede Anfrage über Cloudflare zählt als außen. */
export function isLocalRequest(headers: Headers | undefined): boolean {
  if (!headers || ["cf-connecting-ip", "cf-ray", "cdn-loop", "forwarded"].some((h) => headers.has(h))) return false;
  const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return chain.length > 0 && chain.every(isPrivateIp);
}
