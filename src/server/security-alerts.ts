import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clientIp, WARN_AT } from "@/lib/login-limit";
import { notifyByEmail, notifyUsers } from "@/lib/notify";
import { countDownload, deviceLabel, DOWNLOAD_LIMITS, type DownloadKind } from "@/lib/security-watch";

// Sicherheitswarnungen: immer an der Glocke, mit der Art SECURITY zusätzlich per E-Mail. Eine Warnung darf die
// eigentliche Aktion nie scheitern lassen oder aufhalten.

/** Warnung an den betroffenen Benutzer und alle Admins des Mandanten. */
export async function securityAlert(tenantId: string, userId: string | null, n: { title: string; body: string; link?: string }) {
  try {
    const to = await prisma.user.findMany({
      where: { tenantId, OR: [{ role: "ADMIN" }, ...(userId ? [{ id: userId }] : [])] },
      select: { id: true, email: true },
    });
    await notifyUsers(tenantId, to.map((u) => u.id), n);
    void notifyByEmail(tenantId, "SECURITY", to.map((u) => u.email), n).catch((e) => console.warn("[security]", e instanceof Error ? e.message : e));
  } catch (e) {
    console.warn("[security]", e instanceof Error ? e.message : e);
  }
}

const COOKIE = "havewa_device";
const YEAR_S = 365 * 86_400;
const MAX_USERS = 10; // mehrere Benutzer am selben Gerät

/** Kennung „dieser Benutzer hat sich hier schon angemeldet“; ohne AUTH_SECRET nicht zu fälschen. */
const deviceMark = (userId: string) => createHmac("sha256", process.env.AUTH_SECRET ?? "dev").update(`device:${userId}`).digest("base64url");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Nach jeder Anmeldung: unbekanntes Gerät melden und merken. */
export async function noticeDevice(user: { id: string; tenantId: string; name: string }) {
  try {
    const jar = await cookies();
    const h = await headers();
    const marks = (jar.get(COOKIE)?.value ?? "").split(".").filter(Boolean);
    const mark = deviceMark(user.id);
    const known = marks.some((m) => same(m, mark));
    jar.set(COOKIE, [mark, ...marks.filter((m) => m !== mark)].slice(0, MAX_USERS).join("."), {
      httpOnly: true, sameSite: "lax", path: "/", maxAge: YEAR_S, secure: h.get("x-forwarded-proto") === "https",
    });
    if (known) return;
    await securityAlert(user.tenantId, user.id, {
      title: "Anmeldung auf neuem Gerät",
      body: `${user.name}: ${[deviceLabel(h.get("user-agent")), clientIp(h)].filter(Boolean).join(", ")}`,
      link: "/two-factor",
    });
  } catch (e) {
    console.warn("[security]", e instanceof Error ? e.message : e);
  }
}

type Who = { id: string; tenantId: string; name: string };
const from = (ip: string | null) => (ip ? ` von ${ip}` : "");

/** Viele Fehlversuche in Folge. Beim zweiten Faktor ist das Passwort schon bekannt. */
export async function noticeFailures(user: Who, factor: "password" | "code", ip: string | null) {
  await securityAlert(user.tenantId, user.id, factor === "code"
    ? { title: "Viele falsche Anmeldecodes", body: `${user.name}: Das Passwort war richtig, der zweite Faktor mehrfach falsch${from(ip)}. Bitte das Passwort ändern, falls Sie das nicht waren.`, link: "/two-factor" }
    : { title: "Viele fehlgeschlagene Anmeldungen", body: `${user.name}: ${WARN_AT} Fehlversuche in Folge${from(ip)}.` });
}

/** Konto nach zu vielen Fehlversuchen gesperrt, bis die Verwaltung es freigibt. */
export async function noticeLock(user: Who, failures: number, ip: string | null) {
  await securityAlert(user.tenantId, user.id, { title: "Konto gesperrt", body: `${user.name}: nach ${failures} Fehlversuchen gesperrt, zuletzt${from(ip) || " ohne Adresse"}.`, link: "/settings?tab=users" });
}

/** Dokumente und Exporte je Benutzer zählen; ungewöhnlich viele in kurzer Zeit melden. */
export async function trackDownload(user: { id: string; tenantId: string; name?: string | null; role?: UserRole }, kind: DownloadKind, key: string) {
  const t = await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { alertDocuments: true, alertExports: true } }).catch(() => null);
  const count = countDownload(user.id, kind, key, (kind === "export" ? t?.alertExports : t?.alertDocuments) ?? DOWNLOAD_LIMITS[kind].max);
  if (!count) return;
  await securityAlert(user.tenantId, user.id, {
    title: kind === "export" ? "Ungewöhnlich viele Exporte" : "Ungewöhnlich viele Dokumente abgerufen",
    body: `${user.name ?? "Benutzer"}: ${count} ${kind === "export" ? "Exporte in einer Stunde" : "verschiedene Dokumente in 15 Minuten"}.`,
    link: "/audit",
  });
}
