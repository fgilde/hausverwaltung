import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { decodeCsv } from "@/lib/csv";
import { GET as documentGet } from "../route";
import { GET as attachmentGet } from "@/app/api/inbound-attachments/[id]/route";

// Für HTML/Attribut-Kontext escapen.
function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Lädt seine übrigen Dateien selbst von dort nach. Kein <base> auf den Mudex-Host: Blazor bricht sonst ab,
// weil die Adresse der Seite nicht unter der Basis-URL liegt.
const MUDEX_SCRIPT = "https://www.mudex.org/wc/mudex.js";

/**
 * Liefert eine eigenständige HTML-Seite, die das Mudex File-Display
 * (Blazor-WASM-Webcomponent) hostet. Wird per <iframe src> eingebunden, damit
 * (a) die globalen Mudex-Styles das App-Layout nicht zerlegen und (b) Blazor
 * eine gültige Base-URI hat (srcdoc/about:srcdoc funktioniert mit Blazor nicht).
 * Mudex ist fremder Code: Die Seite läuft in einer CSP-Sandbox ohne eigene Origin und kommt damit weder an
 * die Anmeldung noch an andere Daten. Die Datei steckt deshalb schon in der Seite (Rechteprüfung im Endpunkt).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const sp = new URL(req.url).searchParams;
  const mime = sp.get("mime") ?? "";
  const name = sp.get("name") ?? "Dokument";
  // src=att: noch nicht übernommener Mail-Anhang (#52), sonst Dokument
  const file = await (sp.get("src") === "att" ? attachmentGet : documentGet)(req, { params: Promise.resolve({ id }) });
  if (!file.ok) return file;
  const raw = Buffer.from(await file.arrayBuffer());
  // Text ohne Kennung liest der Betrachter als Windows-1252 („geprÃ¼ft“): als UTF-8 mit BOM übergeben
  const data = (/^text\/(plain|csv)/.test(mime) ? Buffer.from(`\ufeff${decodeCsv(raw)}`) : raw).toString("base64");

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#fff}mudex-file-display{display:block;width:100%;height:100vh}</style>
<script src="${MUDEX_SCRIPT}"></script>
</head>
<body>
<mudex-file-display content-type="${esc(mime)}" file-name="${esc(name)}"></mudex-file-display>
<script>
  const bytes = Uint8Array.from(atob("${data}"), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: document.querySelector("mudex-file-display").getAttribute("content-type") }));
  document.querySelector("mudex-file-display").setAttribute("url", url);
</script>
</body>
</html>`;

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "sandbox allow-scripts allow-downloads" },
  });
}
