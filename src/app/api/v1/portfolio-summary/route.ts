import { portfolioSummary } from "@/lib/api-data";
import { withToken } from "@/lib/api-rest";

export function GET(req: Request) {
  return withToken(req, async (p) => Response.json(await portfolioSummary(p.tenantId)));
}
