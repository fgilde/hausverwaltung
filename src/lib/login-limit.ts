// Begrenzung fehlgeschlagener Anmeldungen (Brute Force / Password Spraying).
// Im Speicher des Prozesses: reicht für die übliche Ein-Container-Installation; bei mehreren
// Instanzen gilt die Grenze je Instanz.

const WINDOW_MS = 15 * 60_000;
/** Fehlversuche je E-Mail-Adresse und Client-IP im Zeitfenster; je IP, damit Fremde kein Konto aussperren können. */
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
  return { account: `a:${email.trim().toLowerCase()}|${ip ?? ""}`, ip: ip ? `i:${ip}` : null };
}

/** true = keine weiteren Versuche zulassen (Konto oder IP über der Grenze). */
export function loginBlocked(email: string, ip: string | null, now = Date.now()): boolean {
  const k = keys(email, ip);
  if ((current(k.account, now)?.count ?? 0) >= MAX_PER_ACCOUNT) return true;
  return !!k.ip && (current(k.ip, now)?.count ?? 0) >= MAX_PER_IP;
}

/** Versuch zählen, schon vor der Passwortprüfung: sonst kämen gleichzeitige Anfragen an der Grenze vorbei. */
export function recordLoginAttempt(email: string, ip: string | null, now = Date.now()) {
  if (failures.size >= MAX_KEYS) for (const [k, e] of failures) if (e.resetAt <= now) failures.delete(k);
  const k = keys(email, ip);
  for (const key of [k.account, k.ip]) {
    if (!key) continue;
    const e = current(key, now);
    if (e) e.count++;
    else if (failures.size < MAX_KEYS) failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  }
}

/** Erfolgreiche Anmeldung: Zähler des Kontos zurücksetzen, den eigenen Versuch bei der IP abziehen. */
export function recordLoginSuccess(email: string, ip: string | null) {
  const k = keys(email, ip);
  failures.delete(k.account);
  const e = k.ip ? failures.get(k.ip) : null;
  if (e) e.count--;
}

/**
 * Client-IP aus x-forwarded-for: der Eintrag des äußersten eigenen Proxys, von rechts gezählt (TRUSTED_PROXY_HOPS,
 * Standard 1). Weiter links Stehendes kann der Client selbst mitschicken.
 */
export function clientIp(headers: Headers | undefined): string | null {
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const list = (headers?.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const fwd = list[Math.max(0, list.length - hops)];
  return fwd || headers?.get("x-real-ip")?.trim() || null;
}

/** Zweiter Faktor: Fehlversuche je Konto über alle Adressen; so weit kommt nur, wer das Passwort schon hat. */
export const MAX_TOTP = 10;
const totpKey = (userId: string) => `t:${userId}`;

export function totpBlocked(userId: string, now = Date.now()): boolean {
  return (current(totpKey(userId), now)?.count ?? 0) >= MAX_TOTP;
}

export function recordTotpAttempt(userId: string, now = Date.now()) {
  const e = current(totpKey(userId), now);
  if (e) e.count++;
  else failures.set(totpKey(userId), { count: 1, resetAt: now + WINDOW_MS });
}

export function clearTotpAttempts(userId: string) {
  failures.delete(totpKey(userId));
}

export function resetLoginLimits() {
  failures.clear();
}
