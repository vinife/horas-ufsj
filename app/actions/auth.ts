"use server";

import { deleteSession } from "@/lib/session";
import { SESSION_COOKIE } from "@/lib/server/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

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
    await deleteSession(sessionId);
  }

  for (const name of AUTH_COOKIES) {
    cookieStore.delete({ name, path: "/" });
  }

  redirect("/login");
}
