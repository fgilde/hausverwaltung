// Begrenzung fehlgeschlagener Anmeldungen (Brute Force / Password Spraying).
// Im Speicher des Prozesses: reicht für die übliche Ein-Container-Installation; bei mehreren
// Instanzen gilt die Grenze je Instanz.

const WINDOW_MS = 15 * 60_000;
/** Fehlversuche je E-Mail-Adresse im Zeitfenster, danach gesperrt bis zum Ablauf. */
export const MAX_PER_ACCOUNT = 10;
/** Fehlversuche je Client-IP im Zeitfenster (viele Konten von einer Adresse). */
export const MAX_PER_IP = 50;
const MAX_KEYS = 10_000;

type Entry = { count: number; resetAt: number };
const failures = new Map<string, Entry>();

function current(key: string, now: number): Entry | null {
  const e = failures.get(key);
  if (!e) return null;
  if (e.resetAt <= now) {
    failures.delete(key);
    return null;
  }
  return e;
}

function keys(email: string, ip: string | null) {
  return { account: `a:${email.trim().toLowerCase()}`, ip: ip ? `i:${ip}` : null };
}

/** true = keine weiteren Versuche zulassen (Konto oder IP über der Grenze). */
export function loginBlocked(email: string, ip: string | null, now = Date.now()): boolean {
  const k = keys(email, ip);
  if ((current(k.account, now)?.count ?? 0) >= MAX_PER_ACCOUNT) return true;
  return !!k.ip && (current(k.ip, now)?.count ?? 0) >= MAX_PER_IP;
}

export function recordLoginFailure(email: string, ip: string | null, now = Date.now()) {
  if (failures.size >= MAX_KEYS) for (const [k, e] of failures) if (e.resetAt <= now) failures.delete(k);
  const k = keys(email, ip);
  for (const key of [k.account, k.ip]) {
    if (!key) continue;
    const e = current(key, now);
    if (e) e.count++;
    else if (failures.size < MAX_KEYS) failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  }
}

/** Erfolgreiche Anmeldung: Zähler des Kontos zurücksetzen (die IP-Zählung bleibt). */
export function recordLoginSuccess(email: string) {
  failures.delete(keys(email, null).account);
}

/** Client-IP aus den Proxy-Headern (erster Eintrag), sonst null. */
export function clientIp(headers: Headers | undefined): string | null {
  const fwd = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || headers?.get("x-real-ip")?.trim() || null;
}

export function resetLoginLimits() {
  failures.clear();
}
