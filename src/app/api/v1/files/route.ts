import { listFiles } from "@/lib/api-files";
import { withToken } from "@/lib/api-rest";

// Verfügbare PDFs, Exporte und Vorlagen mit Parametern.
export function GET(req: Request) {
  return withToken(req, async () => Response.json(listFiles()));
}
