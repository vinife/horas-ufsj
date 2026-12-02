import { deleteSession, getSession, updateSession } from "@/lib/session";
import { db } from "@/lib/db";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

const protectedRoutes = ["/student", "/admin"];
const publicRoutes = ["/login"];
const SESSION_COOKIE = "session";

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
  const sessionId = request.cookies.get(SESSION_COOKIE)?.value;
  const isProtectedRoute = protectedRoutes.some((route) =>
    path.startsWith(route),
  );
  const checksIdentity = path === "/" || publicRoutes.includes(path) || isProtectedRoute;

  const session = sessionId && checksIdentity ? await getSession(sessionId) : null;
  const user = session
    ? await db.user.findUnique({
        where: { id: session.sub },
        select: { id: true, role: true },
      })
    : null;

  if (sessionId && checksIdentity && (!session || !user)) {
    await deleteSession(sessionId);
    const response =
      path === "/login"
        ? NextResponse.next(init)
        : path === "/"
          ? NextResponse.redirect(new URL("/login", request.url))
          : (() => {
              const loginUrl = new URL("/login", request.url);
              if (isProtectedRoute) loginUrl.searchParams.set("callbackUrl", path);
              return NextResponse.redirect(loginUrl);
            })();
    response.cookies.set({
      name: SESSION_COOKIE,
      value: "",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(0),
    });
    return response;
  }

  if (path === "/" && session && user) {
    const home = user.role === "ADMIN" ? "/admin" : "/student";
    return NextResponse.redirect(new URL(home, request.url));
  }

  if (path === "/") {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (isProtectedRoute && !sessionId) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", path);
    return NextResponse.redirect(loginUrl);
  }

  // Otimista: só admins chegam às configurações e à auditoria (a permissão
  // é conferida na página e em cada Server Action).
  if ((path.startsWith("/admin/configuracoes") || path.startsWith("/admin/auditoria")) && session && user) {
    if (user.role !== "ADMIN") return NextResponse.redirect(new URL("/student", request.url));
  }

  if (publicRoutes.includes(path) && session && user) {
    const home = user.role === "ADMIN" ? "/admin" : "/student";
    return NextResponse.redirect(new URL(home, request.url));
  }

  return await updateSession(request, init);
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
