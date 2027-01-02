import { DEFAULT_LOGIN_POLICY, waitAfter, type LoginPolicy } from "@/lib/security-config";

// Begrenzung fehlgeschlagener Anmeldungen (Brute Force / Password Spraying).
// Im Speicher des Prozesses: reicht für die übliche Ein-Container-Installation; bei mehreren
// Instanzen gilt die Grenze je Instanz. Die Sperre des Kontos steht dagegen in der Datenbank.

const WINDOW_MS = 15 * 60_000;
/** So lange zählen Fehlversuche ohne erfolgreiche Anmeldung weiter. */
const KEEP_MS = 24 * 3_600_000;
/** Ab so vielen Fehlversuchen in Folge gibt es eine Warnung. */
export const WARN_AT = 10;
/** Fehlversuche je Client-IP in 15 Minuten (viele Konten von einer Adresse). */
export const MAX_PER_IP = 50;
const MAX_KEYS = 10_000;

type Entry = { count: number; last: number; resetAt: number };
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

/** Zählt und liefert den neuen Stand. `sliding`: jeder Versuch verlängert die Frist. */
function add(key: string, now: number, ms: number, sliding: boolean): number {
  const e = current(key, now);
  if (e) {
    e.count++;
    e.last = now;
    if (sliding) e.resetAt = now + ms;
    return e.count;
  }
  if (failures.size >= MAX_KEYS) for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
  if (failures.size < MAX_KEYS) failures.set(key, { count: 1, last: now, resetAt: now + ms });
  return 1;
}

function waitOf(key: string, p: LoginPolicy, now: number): number {
  const e = current(key, now);
  return e ? Math.max(0, e.last + waitAfter(e.count, p) - now) : 0;
}

const mail = (email: string) => email.trim().toLowerCase();
/** je E-Mail-Adresse und Client-IP, damit Fremde den Inhaber nicht warten lassen können */
const accountKey = (email: string, ip: string | null) => `a:${mail(email)}|${ip ?? ""}`;
const ipKey = (ip: string) => `i:${ip}`;
const totpKey = (userId: string) => `t:${userId}`;

/** Restliche Wartezeit in ms bis zum nächsten Versuch, 0 = jetzt möglich. */
export function loginWait(email: string, ip: string | null, p: LoginPolicy = DEFAULT_LOGIN_POLICY, now = Date.now()): number {
  const e = ip ? current(ipKey(ip), now) : null;
  return Math.max(waitOf(accountKey(email, ip), p, now), e && e.count >= MAX_PER_IP ? e.resetAt - now : 0);
}

/** Versuch zählen, schon vor der Passwortprüfung: sonst kämen gleichzeitige Anfragen an der Grenze vorbei. Liefert die Versuche in Folge. */
export function recordLoginAttempt(email: string, ip: string | null, now = Date.now()): number {
  if (ip) add(ipKey(ip), now, WINDOW_MS, false);
  return add(accountKey(email, ip), now, KEEP_MS, true);
}

/** Passwort richtig: Zähler des Kontos zurücksetzen, den eigenen Versuch bei der IP abziehen. */
export function recordLoginSuccess(email: string, ip: string | null) {
  failures.delete(accountKey(email, ip));
  const e = ip ? failures.get(ipKey(ip)) : null;
  if (e) e.count--;
}

/** Fehlversuche für eine unbekannte Adresse: sie verhält sich wie ein Konto mit Sperre, sonst ließe sich ablesen, welche es gibt. */
export const recordUnknown = (email: string, now = Date.now()) => add(`x:${mail(email)}`, now, KEEP_MS, true);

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
export const totpWait = (userId: string, p: LoginPolicy = DEFAULT_LOGIN_POLICY, now = Date.now()) => waitOf(totpKey(userId), p, now);
export const recordTotpAttempt = (userId: string, now = Date.now()) => add(totpKey(userId), now, KEEP_MS, true);
export const clearTotpAttempts = (userId: string) => void failures.delete(totpKey(userId));

export function resetLoginLimits() {
  failures.clear();
}
