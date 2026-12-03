import { getAuthStrategy } from "@/lib/auth/auth-factory";
import { authProviderSchema } from "@/lib/schemas/auth.schema";
import { NextResponse } from "next/server";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ provider: string }> },
) {
  const { provider } = await params;
  const parseResult = authProviderSchema.safeParse(provider);
  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Provedor de autenticação inválido." },
      { status: 400 },
    );
  }

  // Os cookies OAuth precisam ser enviados ao mesmo host que receberá o
  // callback. AUTH_URL também é o redirect_uri registrado no Google.
  const authUrl = process.env.AUTH_URL;
  if (!authUrl) throw new Error("AUTH_URL não configurada");
  const canonicalSignInUrl = new URL(
    `/api/auth/signin/${provider}`,
    authUrl,
  );
  const requestHost = req.headers.get("host")?.toLowerCase();
  if (requestHost !== canonicalSignInUrl.host.toLowerCase()) {
    return NextResponse.redirect(canonicalSignInUrl);
  }

  const strategy = getAuthStrategy(provider);
  const { url, cookies } = await strategy.getLoginUrl();
  const res = NextResponse.redirect(url);

  if (cookies && provider === "google") {
    const expires = new Date(Date.now() + 10 * 60 * 1000);
    for (const [name, value] of Object.entries(cookies)) {
      res.cookies.set({
        name,
        value,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        expires,
      });
    }
  }

  return res;
}
