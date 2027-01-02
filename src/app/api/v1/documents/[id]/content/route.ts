import { trackDownload } from "@/server/security-alerts";
import { authenticateBearer, unauthorized } from "@/lib/api-auth";
import { actorOf } from "@/lib/api-write";
import { audit } from "@/lib/audit";
import { DocumentFileError, documentFile, replaceDocumentFile } from "@/lib/document-file";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "Dokument nicht gefunden" }, { status: 404 });

/** Datei eines Dokuments laden (#148), mit API-Token statt Browser-Sitzung. */
export async function GET(req: Request, { params }: Ctx) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  const f = await documentFile(p.tenantId, (await params).id);
  if (!f) return notFound();
  await trackDownload({ id: p.userId, tenantId: p.tenantId, name: p.name }, "document", (await params).id);
  const ascii = f.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Datei ersetzen (#148): multipart mit Feld `file` (optional `name`) oder der Inhalt direkt als
 * Body (Content-Type = MIME, Name per `?name=`). id, Kategorie und Verknüpfungen bleiben.
 */
export async function PUT(req: Request, { params }: Ctx) {
  const p = await authenticateBearer(req);
  if (!p) return unauthorized();
  const id = (await params).id;
  const type = req.headers.get("content-type") ?? "";
  let data: Buffer;
  let name: string | null = new URL(req.url).searchParams.get("name");
  let mime: string | null = null;
  if (type.startsWith("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) return Response.json({ error: "Feld file fehlt" }, { status: 400 });
    data = Buffer.from(await file.arrayBuffer());
    name = String(fd.get("name") ?? "") || name || file.name || null;
    mime = file.type || null;
  } else {
    data = Buffer.from(await req.arrayBuffer());
    mime = type.split(";")[0].trim() || null;
  }
  try {
    const doc = await replaceDocumentFile(p.tenantId, id, data, { name, mime });
    if (!doc) return notFound();
    await audit(actorOf(p), "UPDATE", "Document", id, "API: Datei ersetzt");
    return Response.json(doc);
  } catch (e) {
    if (e instanceof DocumentFileError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
