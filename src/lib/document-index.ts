import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";

// Volltextsuche (#157): Textinhalt der Dokumente (PDF-Textlayer, auch nach Texterkennung #148, und
// Textdateien) im Hintergrund lesen und in Document.content ablegen. Neue oder ersetzte Dateien haben
// contentAt = null und werden beim nächsten Durchlauf gelesen, auch alle Bestandsdokumente nach dem Update.

const TEXT_MIME = /^text\/|^application\/(json|xml)$/;
/** Obergrenze je Dokument, damit Suchtreffer klein bleiben. */
export const MAX_CONTENT_CHARS = 200_000;

/** Text einer Datei für die Suche, Leerraum zusammengefasst; null = kein lesbarer Text (Bild, Scan ohne OCR). */
export async function extractContent(buf: Buffer, mime: string, name: string): Promise<string | null> {
  let text: string;
  if (mime === "application/pdf" || name.toLowerCase().endsWith(".pdf")) {
    const { extractText } = await import("unpdf");
    text = (await extractText(new Uint8Array(buf), { mergePages: true })).text;
  } else if (TEXT_MIME.test(mime)) {
    text = buf.toString("utf8");
  } else {
    return null;
  }
  // NUL und andere Steuerzeichen (kommen in PDF-Textlayern vor) nimmt Postgres in TEXT nicht an
  const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_CONTENT_CHARS);
  return clean || null;
}

/**
 * Eine Charge noch nicht gelesener Dokumente indizieren. Gespeichert wird nur, wenn die Datei inzwischen
 * nicht ersetzt wurde (gleicher storageKey), sonst liest der nächste Durchlauf die neue Fassung.
 */
export async function indexPendingDocuments(limit = 25): Promise<number> {
  const docs = await prisma.document.findMany({
    where: { contentAt: null },
    select: { id: true, storageKey: true, mime: true, name: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  for (const d of docs) {
    let content: string | null = null;
    try {
      content = await extractContent(await readFile(d.storageKey), d.mime, d.name);
    } catch (e) {
      console.warn(`[index] Dokument ${d.id}:`, (e as Error).message); // kaputte Datei: nicht endlos neu versuchen
    }
    const where = { id: d.id, storageKey: d.storageKey };
    try {
      await prisma.document.updateMany({ where, data: { content, contentAt: new Date() } });
    } catch (e) {
      // ein Dokument darf die Charge nicht blockieren: ohne Text als gelesen markieren
      console.warn(`[index] Dokument ${d.id} nicht gespeichert:`, (e as Error).message.split("\n").pop());
      await prisma.document.updateMany({ where, data: { content: null, contentAt: new Date() } });
    }
  }
  return docs.length;
}

// ponytail: Intervall im App-Prozess wie die anderen Scheduler; bei mehreren Instanzen liest jede (harmlos).
const TICK_MS = 30_000;
const g = globalThis as unknown as { __havewaIndexTimer?: ReturnType<typeof setInterval>; __havewaIndexRunning?: boolean };

async function tick() {
  if (g.__havewaIndexRunning) return;
  g.__havewaIndexRunning = true;
  try {
    while ((await indexPendingDocuments()) > 0) {
      /* Bestand in Chargen abarbeiten */
    }
  } catch (e) {
    console.warn("[index]", (e as Error).message);
  } finally {
    g.__havewaIndexRunning = false;
  }
}

export function startDocumentIndexScheduler() {
  if (g.__havewaIndexTimer) return;
  g.__havewaIndexTimer = setInterval(() => void tick(), TICK_MS);
  setTimeout(() => void tick(), 5_000);
}
