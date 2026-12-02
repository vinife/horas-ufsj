import { audit, auditStandalone } from "@/lib/audit/audit";
import {
  contextFromHeaders,
  runWithRequestContext,
  type AuditActor,
} from "@/lib/audit/context";
import {
  getUserTypeFromEmail,
  isInstitutionalEmail,
  normalizeEmail,
} from "@/lib/auth/access-control";
import { getAuthStrategy } from "@/lib/auth/auth-factory";
import { GoogleOAuthSessionError } from "@/lib/auth/strategies/google-strategy";
import {
  EMPTY_ADMIN_PERMISSIONS,
  toAdminPermissions,
} from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { createLogger } from "@/lib/logger";
import { authProviderSchema } from "@/lib/schemas/auth.schema";
import { createSession } from "@/lib/session";
import { NextResponse } from "next/server";

const log = createLogger("Auth");
const BASE_URL = process.env.AUTH_URL;

/** Conta criada no primeiro login: cadastro e auditoria na mesma transação. */
async function createUserWithAudit(args: Parameters<typeof db.user.create>[0]) {
  return db.$transaction(async (tx) => {
    const created = await tx.user.create(args);
    await audit(tx, {
      action: "user.create",
      entityType: "User",
      entityId: created.id,
      actor: {
        type: "user",
        id: created.id,
        label: created.name ?? created.email,
      },
      metadata: {
        origin: "first-login",
        role: created.role,
        accessStatus: created.accessStatus,
        firstAdmin:
          created.role === "ADMIN" && created.accessStatus === "APPROVED",
      },
    });
    return created;
  });
}

function clearGoogleCookies(res: NextResponse) {
  for (const name of [
    "oauth_state_google",
    "oauth_nonce_google",
    "oauth_pkce_google",
  ]) {
    res.cookies.set({
      name,
      value: "",
      expires: new Date(0),
      path: "/",
    });
  }
}

type LoginFailureReason =
  | "provider-error"
  | "missing-email"
  | "unauthorized-domain"
  | "pending-approval"
  | "access-rejected";

/** Falha de login na auditoria (sem tokens; e-mail externo só pelo domínio). */
function auditLoginFailure(
  provider: string,
  reason: LoginFailureReason,
  actor?: AuditActor,
) {
  return auditStandalone({
    action: "auth.login.failure",
    outcome: "denied",
    actor: actor ?? { type: "user", id: null, label: "desconhecido" },
    metadata: { provider, reason },
  });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ provider: string }> },
) {
  return runWithRequestContext(
    contextFromHeaders(req.headers, "GET /api/auth/callback/[provider]"),
    () => handleCallback(req, context),
  );
}

async function handleCallback(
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

  const strategy = getAuthStrategy(provider);
  let profile: Awaited<ReturnType<typeof strategy.validateCallback>>;
  try {
    profile = await strategy.validateCallback(req);
  } catch (error) {
    await auditLoginFailure(provider, "provider-error");
    if (error instanceof GoogleOAuthSessionError) {
      const url = new URL("/login", BASE_URL);
      url.searchParams.set("error", "oauth-session-expired");
      const res = NextResponse.redirect(url);
      clearGoogleCookies(res);
      return res;
    }
    throw error;
  }

  if (!profile.email) {
    if (provider === "institucional") {
      // Sem dados pessoais no log: só quais atributos o CAS devolveu.
      log.error("Perfil do CAS sem e-mail", {
        provider,
        attributes: Object.keys(profile),
      });
    }
    await auditLoginFailure(provider, "missing-email");
    throw new Error("E-mail obrigatório para entrar");
  }

  const email = normalizeEmail(profile.email);

  if (!isInstitutionalEmail(email)) {
    await auditLoginFailure(provider, "unauthorized-domain", {
      type: "user",
      id: null,
      label: `domínio externo (@${email.split("@")[1] ?? "?"})`,
    });
    const url = new URL("/login", BASE_URL);
    url.searchParams.set("error", "unauthorized-domain");
    const res = NextResponse.redirect(url);
    if (provider === "google") clearGoogleCookies(res);
    return res;
  }

  let user = await db.user.findUnique({ where: { email } });
  const userType = getUserTypeFromEmail(email);
  const hasApprovedAdmins =
    userType === "ADMIN"
      ? (await db.user.count({
          where: { role: "ADMIN", accessStatus: "APPROVED" },
        })) > 0
      : true;
  const shouldBootstrapFirstAdmin = userType === "ADMIN" && !hasApprovedAdmins;

  if (!user) {
    if (shouldBootstrapFirstAdmin) {
      user = await createUserWithAudit({
        data: {
          email,
          name: profile.name ?? undefined,
          role: "ADMIN",
          accessStatus: "APPROVED",
          reviewedAt: new Date(),
          canManageComplementar: true,
          canManageExtensao: true,
          canManageEstagio: true,
          canManageUsers: true,
          canViewAuditLog: true,
        },
      });
    } else if (userType === "ADMIN") {
      user = await createUserWithAudit({
        data: {
          email,
          name: profile.name ?? undefined,
          role: "ADMIN",
          accessStatus: "PENDING",
          canManageComplementar: false,
          canManageExtensao: false,
          canManageEstagio: false,
          canManageUsers: false,
          canViewAuditLog: false,
        },
      });
    } else if (userType === "STUDENT") {
      user = await createUserWithAudit({
        data: {
          email,
          name: profile.name ?? undefined,
          role: "STUDENT",
          accessStatus: "APPROVED",
        },
      });

      // user = await db.user.upsert({
      //   where: { email },
      //   update: {
      //     name: profile.name ?? undefined,
      //   },
      //   create: {
      //     email,
      //     name: profile.name ?? undefined,
      //     role: "STUDENT",
      //     accessStatus: "PENDING",
      //   },
      // });

      if (user.accessStatus !== "APPROVED") {
        await auditLoginFailure(
          provider,
          user.accessStatus === "REJECTED"
            ? "access-rejected"
            : "pending-approval",
          {
            type: "user",
            id: user.id,
            label: user.name ?? user.email,
          },
        );
        const url = new URL("/login", BASE_URL);
        url.searchParams.set(
          "error",
          user.accessStatus === "REJECTED"
            ? "access-rejected"
            : "pending-approval",
        );
        const res = NextResponse.redirect(url);
        if (provider === "google") clearGoogleCookies(res);
        return res;
      }
    }
  } else if (user.accessStatus !== "APPROVED") {
    await auditLoginFailure(
      provider,
      user.accessStatus === "REJECTED" ? "access-rejected" : "pending-approval",
      {
        type: "user",
        id: user.id,
        label: user.name ?? user.email,
      },
    );
    await db.user.update({
      where: { id: user.id },
      data: {
        name: profile.name ?? user.name ?? undefined,
      },
    });

    const url = new URL("/login", BASE_URL);
    url.searchParams.set(
      "error",
      user.accessStatus === "REJECTED" ? "access-rejected" : "pending-approval",
    );
    const res = NextResponse.redirect(url);
    if (provider === "google") clearGoogleCookies(res);
    return res;
  } else {
    user = await db.user.update({
      where: { id: user.id },
      data: {
        name: profile.name ?? user.name ?? undefined,
      },
    });
  }

  if (!user) {
    throw new Error("Usuário inválido durante o callback de autenticação");
  }

  const role = user.role === "ADMIN" ? "admin" : "student";
  const permissionRecord =
    role === "admin"
      ? await db.user.findUnique({
          where: { id: user.id },
          select: {
            canManageComplementar: true,
            canManageExtensao: true,
            canManageEstagio: true,
            canManageUsers: true,
            canViewAuditLog: true,
          },
        })
      : null;
  const permissions =
    role === "admin" && permissionRecord
      ? toAdminPermissions(permissionRecord)
      : EMPTY_ADMIN_PERMISSIONS;

  const session = await createSession({
    sub: user.id,
    email,
    name: profile.name,
    provider: profile.provider,
    role,
    permissions,
  });

  await auditStandalone({
    action: "auth.login.success",
    entityType: "User",
    entityId: user.id,
    actor: {
      type: "user",
      id: user.id,
      label: profile.name ?? user.name ?? email,
    },
    metadata: { provider: profile.provider, role },
  });

  const redirectPath = role === "admin" ? "/admin" : "/student";
  const redirectUrl = new URL(redirectPath, BASE_URL);
  const res = NextResponse.redirect(redirectUrl);

  res.cookies.set({
    name: "session",
    value: session.id,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });

  if (provider === "google") clearGoogleCookies(res);

  return res;
}
