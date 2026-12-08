import { execFile } from "node:child_process";
import { mkdtemp, readFile as readTmp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";
import { replaceDocumentFile } from "@/lib/document-file";

/**
 * Texterkennung für gescannte PDFs (#148). Zwei Wege:
 * - integriert: ocrmypdf + Tesseract im Image (Build-Arg OCR=true, Standard), Programm per HAVEWA_OCR_BIN
 * - externer Dienst: URL in den Einstellungen bzw. HAVEWA_OCR_URL, hat Vorrang vor dem integrierten.
 *   Erwartet POST multipart (file, languages) und liefert die PDF mit Textlayer zurück; Stirling-PDF
 *   (…/api/v1/misc/ocr-pdf) wird an der URL erkannt und mit dessen Feldern angesprochen.
 */
export class OcrError extends Error {}

export type OcrEngine = { kind: "builtin"; version: string } | { kind: "url"; url: string };

const DEFAULT_LANGUAGES = "deu+eng";
const bin = () => process.env.HAVEWA_OCR_BIN || "ocrmypdf";

function run(cmd: string, args: string[], timeout: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      // Exit-Code; Programm fehlt (ENOENT) oder Timeout → -1
      const code = !err ? 0 : typeof err.code === "number" ? err.code : -1;
      resolve({ code, stdout: String(stdout), stderr: String(stderr || (err && !stdout ? err.message : "")) });
    });
  });
}

let builtin: Promise<string | null> | null = null;
/** Version von ocrmypdf, wenn im Image vorhanden (einmal geprüft), sonst null. */
export function builtinOcr(): Promise<string | null> {
  builtin ??= run(bin(), ["--version"], 15_000).then((r) => (r.code === 0 ? r.stdout.trim() || "?" : null));
  return builtin;
}

/** Wirksamer OCR-Weg eines Mandanten: eigene URL, sonst HAVEWA_OCR_URL, sonst integriert, sonst null. */
export async function ocrEngine(tenant: { ocrUrl: string | null } | null): Promise<OcrEngine | null> {
  const url = tenant?.ocrUrl?.trim() || process.env.HAVEWA_OCR_URL?.trim();
  if (url) return { kind: "url", url };
  const version = await builtinOcr();
  return version ? { kind: "builtin", version } : null;
}

/** Sprachen für Tesseract, z. B. "deu+eng"; nur Buchstaben/Unterstrich, sonst Standard. */
export function ocrLanguages(v: string | null | undefined): string {
  const s = v?.trim();
  return s && /^[a-z_]{3,}(\+[a-z_]{3,})*$/i.test(s) ? s : process.env.HAVEWA_OCR_LANGUAGES?.trim() || DEFAULT_LANGUAGES;
}

const isPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";

/** PDF erkennen lassen; liefert die PDF mit Textlayer. Seiten mit Text bleiben unverändert (--skip-text). */
export async function runOcr(pdf: Buffer, engine: OcrEngine, languages: string): Promise<Buffer> {
  if (!isPdf(pdf)) throw new OcrError("Texterkennung nur für PDF-Dateien");
  if (engine.kind === "url") {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(pdf)], { type: "application/pdf" });
    if (/\/api\/v1\/misc\/ocr-pdf\/?$/.test(new URL(engine.url).pathname)) {
      // Stirling-PDF
      form.append("fileInput", blob, "document.pdf");
      for (const l of languages.split("+")) form.append("languages", l);
      form.append("ocrType", "skip-text");
      form.append("ocrRenderType", "sandwich");
    } else {
      form.append("file", blob, "document.pdf");
      form.append("languages", languages);
    }
    const res = await fetch(engine.url, { method: "POST", body: form, signal: AbortSignal.timeout(10 * 60_000) }).catch((e: Error) => {
      throw new OcrError(`OCR-Dienst nicht erreichbar: ${e.message}`);
    });
    const out = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new OcrError(`OCR-Dienst antwortet mit HTTP ${res.status}: ${out.toString("utf8").slice(0, 200)}`);
    if (!isPdf(out)) throw new OcrError("OCR-Dienst hat keine PDF geliefert");
    return out;
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "havewa-ocr-"));
  try {
    const input = path.join(dir, "in.pdf");
    const output = path.join(dir, "out.pdf");
    await writeFile(input, pdf);
    const r = await run(bin(), ["--skip-text", "-l", languages, "--output-type", "pdf", "--jobs", "2", input, output], 10 * 60_000);
    // 0 = ok, 10 = ok mit Warnung (z. B. PDF/A nicht möglich)
    if (r.code !== 0 && r.code !== 10) {
      const last = r.stderr.trim().split("\n").filter(Boolean).pop() ?? "";
      throw new OcrError(r.code === 8 ? "PDF ist verschlüsselt" : `ocrmypdf fehlgeschlagen (${r.code}): ${last}`);
    }
    return await readTmp(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Seitentexte einer PDF (Textlayer). */
async function pdfPages(pdf: Buffer): Promise<string[]> {
  const { extractText } = await import("unpdf");
  return (await extractText(new Uint8Array(pdf), { mergePages: false })).text;
}

/** Gescannt = im Schnitt weniger als 20 Zeichen Text je Seite. */
export async function looksScanned(pdf: Buffer): Promise<boolean> {
  if (!isPdf(pdf)) return false;
  const pages = await pdfPages(pdf).catch(() => null);
  if (!pages?.length) return false;
  return pages.reduce((n, t) => n + t.replace(/\s/g, "").length, 0) < 20 * pages.length;
}

/**
 * Dokument per OCR erkennen und die Datei durch die PDF mit Textlayer ersetzen (#148); id, Kategorie und
 * Verknüpfungen bleiben. null = nicht gefunden (anderer Mandant).
 */
export function ocrDocument(tenantId: string, id: string): Promise<{ id: string; pages: number; chars: number } | null> {
  return serial(() => recognise(tenantId, id));
}

async function recognise(tenantId: string, id: string): Promise<{ id: string; pages: number; chars: number } | null> {
  const d = await prisma.document.findFirst({ where: { id, tenantId }, select: { storageKey: true, mime: true, name: true } });
  if (!d) return null;
  if (d.mime !== "application/pdf" && !d.name.toLowerCase().endsWith(".pdf")) throw new OcrError("Texterkennung nur für PDF-Dateien");
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { ocrUrl: true, ocrLanguages: true } });
  const engine = await ocrEngine(tenant);
  if (!engine) throw new OcrError("Keine Texterkennung eingerichtet: Image mit OCR bauen oder in den Einstellungen einen OCR-Dienst eintragen");
  const out = await runOcr(await readFile(d.storageKey), engine, ocrLanguages(tenant?.ocrLanguages));
  await replaceDocumentFile(tenantId, id, out, { mime: "application/pdf" });
  await prisma.document.update({ where: { id }, data: { ocrAt: new Date() } });
  const pages = await pdfPages(out).catch(() => [] as string[]);
  return { id, pages: pages.length, chars: pages.reduce((n, t) => n + t.trim().length, 0) };
}

// ponytail: Warteschlange im Prozess, eine Erkennung nach der anderen (Upload, Button und API, nie zweimal
// gleichzeitig an einer Datei); nach Neustart verloren, dann per ocr_document bzw. Button nachholen.
// Dauerhafte Jobtabelle, wenn das stört.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

/** Nach dem Hochladen (#148): gescannte PDF im Hintergrund erkennen, wenn der Mandant das eingeschaltet hat. */
export function queueOcr(tenantId: string, id: string): void {
  void serial(async () => {
    try {
      const d = await prisma.document.findFirst({ where: { id, tenantId }, select: { storageKey: true, mime: true, name: true, ocrAt: true } });
      if (!d || d.ocrAt) return;
      if (d.mime !== "application/pdf" && !d.name.toLowerCase().endsWith(".pdf")) return;
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { ocrOnUpload: true, ocrUrl: true } });
      if (!tenant?.ocrOnUpload || !(await ocrEngine(tenant))) return;
      if (!(await looksScanned(await readFile(d.storageKey)))) return;
      await recognise(tenantId, id);
    } catch (e) {
      console.error(`[ocr] Dokument ${id}:`, (e as Error).message);
    }
  });
}
