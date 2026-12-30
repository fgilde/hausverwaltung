import { listRecords } from "@/lib/api-read";
import { queryArgs, withToken } from "@/lib/api-rest";
import { apiCreate } from "@/lib/api-write";

type Ctx = { params: Promise<{ entity: string }> };

// Liste mit Filtern und Seiten: {entity, total, offset, limit, rows}
export function GET(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => Response.json(await listRecords(p, (await params).entity, queryArgs(req))));
}

export function POST(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => Response.json(await apiCreate(p, (await params).entity, await req.json().catch(() => ({}))), { status: 201 }));
}
