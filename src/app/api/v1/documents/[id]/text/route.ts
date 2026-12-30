import { withToken } from "@/lib/api-rest";
import { getDocumentText } from "@/lib/document-text";

// Text eines Dokuments: ?maxChars=
export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withToken(req, async (p) => {
    const r = await getDocumentText(p.tenantId, (await params).id, Number(new URL(req.url).searchParams.get("maxChars")) || undefined);
    return r ? Response.json(r) : Response.json({ error: "Dokument nicht gefunden" }, { status: 404 });
  });
}
