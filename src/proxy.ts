import { NextResponse, type NextRequest } from "next/server";
import { decideAccess } from "@/lib/security/access";
import { isHeavyRequest, rateLimited } from "@/lib/security/rate-limit";

/**
 * Next.js 16 request proxy (the successor of middleware.ts). All decisions live in lib/security/access.ts.
 * With no SLIDEFORGE_ACCESS_PASSWORD every page is open; who may open which deck is decided in lib/security/visitor.ts.
 */
export function proxy(request: NextRequest) {
  const decision = decideAccess(
    { pathname: request.nextUrl.pathname, authorization: request.headers.get("authorization") },
    {
      SLIDEFORGE_ACCESS_PASSWORD: process.env.SLIDEFORGE_ACCESS_PASSWORD,
      SLIDEFORGE_ENABLE_SYSTEM_API: process.env.SLIDEFORGE_ENABLE_SYSTEM_API,
      NODE_ENV: process.env.NODE_ENV,
    },
  );
  if (decision.allow) return (isHeavyRequest(request.method, request.nextUrl.pathname) && rateLimited(request, "heavy")) || NextResponse.next();

  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (decision.challenge) headers["WWW-Authenticate"] = 'Basic realm="SlideForge AI", charset="UTF-8"';
  return new NextResponse(decision.message, { status: decision.status, headers });
}

export const config = {
  // Skip Next.js internals and static files; everything else (pages and /api) is evaluated.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
