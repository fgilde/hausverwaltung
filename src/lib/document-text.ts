import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";
import { ocrEngine } from "@/lib/ocr";

const TEXT_MIME = /^text\/|^application\/(json|xml)$/;

/**
 * Text eines Dokuments seitenweise für MCP (#142), z. B. Teilungserklärung. Nur der Textlayer der PDF,
 * gescannte PDFs ohne Text liefern leere Seiten und einen Hinweis. Nach Texterkennung (#148) ocr: true,
 * der Text kann dann Erkennungsfehler enthalten. null = nicht gefunden (anderer Mandant).
 */
export async function getDocumentText(tenantId: string, id: string, maxChars?: number) {
  const d = await prisma.document.findFirst({ where: { id, tenantId }, select: { id: true, name: true, mime: true, storageKey: true, ocrAt: true } });
  if (!d) return null;
  const buf = await readFile(d.storageKey);
  let raw: string[];
  if (d.mime === "application/pdf" || d.name.toLowerCase().endsWith(".pdf")) {
    const { extractText } = await import("unpdf");
    raw = (await extractText(new Uint8Array(buf), { mergePages: false })).text;
  } else if (TEXT_MIME.test(d.mime)) {
    raw = [buf.toString("utf8")];
  } else {
    throw new Error(`Kein Text lesbar aus ${d.mime}: nur PDF- und Textdokumente`);
  }
  let left = maxChars && maxChars > 0 ? maxChars : Infinity;
  const pages: { page: number; text: string }[] = [];
  for (const [i, t] of raw.entries()) {
    if (left <= 0) break;
    const text = t.slice(0, left);
    left -= text.length;
    pages.push({ page: i + 1, text });
  }
  const truncated = pages.reduce((s, p) => s + p.text.length, 0) < raw.reduce((s, t) => s + t.length, 0);
  const noText = raw.every((t) => !t.trim());
  const ocr = noText && !d.ocrAt ? await ocrEngine(await prisma.tenant.findUnique({ where: { id: tenantId }, select: { ocrUrl: true } })) : null;
  return {
    id: d.id, name: d.name, mime: d.mime, totalPages: raw.length,
    pages: noText ? [] : pages,
    ...(d.ocrAt ? { ocr: true } : {}),
    ...(truncated && !noText ? { truncated: true } : {}),
    ...(noText
      ? {
          hint: ocr
            ? "Kein Textlayer gefunden (gescannte PDF?). Texterkennung starten: run_operation ocr_document {id}, danach erneut get_document_text."
            : d.ocrAt
              ? "Auch nach Texterkennung kein Text gefunden (leere oder unlesbare Seiten?)."
              : "Kein Textlayer gefunden (gescannte PDF?). Texterkennung ist nicht eingerichtet: Datei laden (get_document_content bzw. GET /api/v1/documents/{id}/content), extern erkennen und per run_operation replace_document_file bzw. PUT /api/v1/documents/{id}/content ersetzen.",
        }
      : {}),
  };
}
