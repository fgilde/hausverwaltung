import type { LetterStatus } from "@prisma/client";

// Zustellung und Auslieferungsbeleg bei Einschreiben (#389): ohne den Beleg ist der Zugang kaum zu beweisen,
// und die Post hält ihn nur 15 Monate zum Abruf bereit.

const DAY = 86_400_000;
const AFTER_DELIVERY = 3;
const AFTER_SENDING = 10; // Zustellung unbekannt
const KEEP_MONTHS = 15;

type ProofLetter = { status: LetterStatus; provider: string | null; options: unknown; sentAt: Date | null; deliveredAt: Date | null; proofId: string | null };

/** Einschreiben: Pingen als Versandprodukt, E-POST als eigene Angabe. */
export function isRegistered(options: unknown): boolean {
  const o = (options ?? {}) as { product?: unknown; registered?: unknown };
  return o.product === "registered" || !!o.registered;
}

/** Beim Anbieter eingereichtes Einschreiben, zu dem ein Beleg gehört (kein Testversand). */
export function needsProof(l: Pick<ProofLetter, "status" | "options" | "sentAt">): boolean {
  return !!l.sentAt && (l.status === "VERSENDET" || l.status === "ZUGESTELLT") && isRegistered(l.options) && !(l.options as { test?: boolean }).test;
}

/** Ende der Abrufbarkeit bei der Post. */
export function proofDeadline(sentAt: Date): Date {
  const d = new Date(sentAt);
  d.setUTCMonth(d.getUTCMonth() + KEEP_MONTHS);
  return d;
}

/** Ab wann an den fehlenden Beleg erinnert wird; null = keine Erinnerung (mehr). */
export function proofReminder(l: ProofLetter, now: Date): Date | null {
  if (l.proofId || !needsProof(l) || proofDeadline(l.sentAt!) < now) return null;
  const due = l.deliveredAt ? new Date(+l.deliveredAt + AFTER_DELIVERY * DAY) : new Date(+l.sentAt! + AFTER_SENDING * DAY);
  return due <= now ? due : null;
}

/** Sendungsverfolgung der Deutschen Post zur Sendungsnummer. */
export function trackingUrl(no: string): string {
  return `https://www.deutschepost.de/de/s/sendungsverfolgung.html?piececode=${encodeURIComponent(no.replace(/\s/g, ""))}`;
}

/** Erlaubte Belege am Dateianfang erkannt: PDF, PNG, JPEG. */
export function proofType(b: Uint8Array): { mime: string; ext: string } | null {
  const head = String.fromCharCode(...b.subarray(0, 4));
  if (head === "%PDF") return { mime: "application/pdf", ext: ".pdf" };
  if (head === "\x89PNG") return { mime: "image/png", ext: ".png" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: ".jpg" };
  return null;
}
