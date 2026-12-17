import type { LetterStatus } from "@prisma/client";

// Brief-Entwürfe: welche Briefe sich noch bearbeiten lassen.

/** Noch nicht eingereicht (Entwurf oder fehlgeschlagen) und aus dem Brieftext erzeugt. */
export function letterEditable(l: { status: LetterStatus; fixedPdf: boolean }): boolean {
  return (l.status === "ENTWURF" || l.status === "FEHLER") && !l.fixedPdf;
}

/** Dateiname des Brief-PDFs aus dem Betreff. */
export function letterPdfName(subject: string): string {
  return `Brief ${subject.replace(/[\\/:*?"<>|]/g, "-").slice(0, 80)}.pdf`;
}
