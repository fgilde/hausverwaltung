import { getRecord } from "@/lib/api-read";
import { withToken } from "@/lib/api-rest";
import { apiDelete, apiUpdate } from "@/lib/api-write";

type Ctx = { params: Promise<{ entity: string; id: string }> };

// Einzelabruf mit allen Feldern: ?include=beziehung,… ; Einstellungen: settings/current
export function GET(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => {
    const { entity, id } = await params;
    return Response.json(await getRecord(p, entity, entity === "settings" && id === "current" ? "" : id, new URL(req.url).searchParams.get("include") ?? undefined));
  });
}

export function PATCH(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => {
    const { entity, id } = await params;
    return Response.json(await apiUpdate(p, entity, id, await req.json().catch(() => ({}))));
  });
}

export function DELETE(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => {
    const { entity, id } = await params;
    return Response.json(await apiDelete(p, entity, id));
  });
}
