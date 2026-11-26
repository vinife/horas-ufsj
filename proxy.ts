import { getSession, updateSession } from "@/lib/session";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const protectedRoutes = ["/student", "/admin"];
const publicRoutes = ["/login"];

const REQUEST_ID = /^[A-Za-z0-9._:-]{8,100}$/;

/**
 * Id da requisição: o do Caddy (X-Request-Id) ou um novo. Vai para o app
 * (headers da requisição → auditoria e logs) e volta no header da resposta.
 */
export default async function proxy(request: NextRequest) {
  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-request-id", requestId);

  const response = await route(request, { request: { headers: requestHeaders } });
  response.headers.set("x-request-id", requestId);
  return response;
}

async function route(request: NextRequest, init: Parameters<typeof NextResponse.next>[0]) {
  const path = request.nextUrl.pathname;
  const session = request.cookies.get("session")?.value;
  const isProtectedRoute = protectedRoutes.some((route) =>
    path.startsWith(route),
  );

  if (path === "/" && session) {
    const data = await getSession(session);
    if (!data) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    const home = data.role === "admin" ? "/admin" : "/student";
    return NextResponse.redirect(new URL(home, request.url));
  }

  if (path === "/") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (isProtectedRoute && !session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", path);
    return NextResponse.redirect(loginUrl);
  }

  // Otimista: só admins chegam às configurações e à auditoria (a permissão
  // é conferida na página e em cada Server Action).
  if ((path.startsWith("/admin/configuracoes") || path.startsWith("/admin/auditoria")) && session) {
    const data = await getSession(session);
    if (!data) return NextResponse.redirect(new URL("/login", request.url));
    if (data.role !== "admin") return NextResponse.redirect(new URL("/student", request.url));
  }

  if (publicRoutes.includes(path) && session) {
    const data = await getSession(session);
    if (!data) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    const home = data.role === "admin" ? "/admin" : "/student";
    return NextResponse.redirect(new URL(home, request.url));
  }

  return await updateSession(request, init);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
