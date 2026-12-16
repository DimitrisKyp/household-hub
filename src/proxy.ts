// Runs before every page request (Next.js 16 "Proxy", formerly Middleware).
// 1. Optimistic sign-in check: it looks for the session cookie and sends visitors without one to
//    /sign-in. It does NOT validate the session — the Data Access Layer (lib/dal.ts) does that.
// 2. A Content-Security-Policy with a fresh nonce for each page (lib/csp.ts). Next.js reads the
//    nonce from the request's header and puts it on its scripts. Every page already renders per
//    request (they read cookies), so this costs no static rendering.
import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, createNonce } from "@/lib/csp";

const PUBLIC_PATHS = [
  "/sign-in",
  "/sign-up",
  "/check-email",
  "/email-verified",
  "/forgot-password",
  "/reset-password",
  "/invite",
  "/privacy",
  "/terms",
  // Files for search engines, share previews and "add to home screen".
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/opengraph-image",
];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`));
  if (isPublic || getSessionCookie(request)) {
    const nonce = createNonce();
    const policy = contentSecurityPolicy(nonce, { dev: process.env.NODE_ENV === "development" });
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", policy);
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", policy);
    return response;
  }

  const signInUrl = new URL("/sign-in", request.url);
  if (pathname !== "/") signInUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  // Skip API routes, Next.js internals and static files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
