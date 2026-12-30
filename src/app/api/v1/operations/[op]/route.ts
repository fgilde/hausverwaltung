import { runOperation } from "@/lib/api-ops";
import { withToken } from "@/lib/api-rest";

export function POST(req: Request, { params }: { params: Promise<{ op: string }> }) {
  return withToken(req, async (p) => Response.json(await runOperation(p, (await params).op, (await req.json().catch(() => null)) ?? {})));
}
