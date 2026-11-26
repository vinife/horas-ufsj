"use server";

import { auditStandalone } from "@/lib/audit/audit";
import { contextFromHeaders, runWithRequestContext } from "@/lib/audit/context";
import { demoLoginKindSchema } from "@/lib/schemas/auth.schema";
import { deleteSession, getSession } from "@/lib/session";
import { SESSION_COOKIE } from "@/lib/server/auth";
import { isDemoLoginEnabled, startDemoSession } from "@/lib/server/demo-login";
import { parseOrThrow } from "@/lib/validators/parse";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

const AUTH_COOKIES = [
  SESSION_COOKIE,
  "oauth_state_google",
  "oauth_nonce_google",
  "oauth_pkce_google",
];

/** Encerra a sessão no Redis, limpa os cookies de autenticação e volta ao login. */
export async function signOutAction() {
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;
  if (sessionId) {
    const session = await getSession(sessionId);
    if (session) {
      await runWithRequestContext(contextFromHeaders(await headers(), "signOutAction"), () =>
        auditStandalone({
          action: "auth.logout",
          entityType: "User",
          entityId: session.sub,
          actor: { type: "user", id: session.sub, label: session.name ?? session.email ?? session.sub },
        }),
      );
    }
    await deleteSession(sessionId);
  }

  for (const name of AUTH_COOKIES) {
    cookieStore.delete({ name, path: "/" });
  }

  redirect("/login");
}

/**
 * Entra com uma conta de demonstração (aluno ou administrador). Só existe com
 * `DEMO_LOGIN=true`; sem a variável responde 404 (ver lib/server/demo-login.ts).
 */
export async function demoSignInAction(kind: unknown) {
  if (!isDemoLoginEnabled()) notFound();
  const parsedKind = parseOrThrow(demoLoginKindSchema, kind);

  const { session, redirectTo } = await runWithRequestContext(
    contextFromHeaders(await headers(), "demoSignInAction"),
    () => startDemoSession(parsedKind),
  );

  const cookieStore = await cookies();
  cookieStore.set({
    name: SESSION_COOKIE,
    value: session.id,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });

  redirect(redirectTo);
}
