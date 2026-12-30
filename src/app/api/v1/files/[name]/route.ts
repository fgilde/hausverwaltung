import { fileResponse } from "@/lib/api-files";
import { queryArgs, withToken } from "@/lib/api-rest";

type Ctx = { params: Promise<{ name: string }> };

// Datei laden: Parameter in der URL, längere (letter-preview) per POST als JSON.
export function GET(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => fileResponse(p, (await params).name, queryArgs(req)));
}

export function POST(req: Request, { params }: Ctx) {
  return withToken(req, async (p) => fileResponse(p, (await params).name, (await req.json().catch(() => null)) ?? {}));
}
