import { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/** Sprache wählen und die aufgerufene Adresse weitergeben, damit die Anmeldung danach dorthin zurückführt. */
export default function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-havewa-path", req.nextUrl.pathname + req.nextUrl.search);
  return intl(new NextRequest(req, { headers }));
}

export const config = {
  matcher: ["/((?!api|_next|_vercel|marketing|.*\\..*).*)"],
};
