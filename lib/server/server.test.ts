import { beforeEach, describe, expect, test } from "bun:test";

import { fake, resetFakes, signIn, stub } from "./testing/setup";

const { runAction } = await import("./action");
const { DomainError, unprocessable } = await import("./errors");
const { requireAdmin, requireStudent } = await import("./auth");

function adminUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "admin-1",
    role: "ADMIN",
    accessStatus: "APPROVED",
    canManageComplementar: true,
    canManageExtensao: false,
    canManageEstagio: false,
    canManageUsers: false,
    ...overrides,
  };
}

beforeEach(resetFakes);

describe("runAction", () => {
  test("embrulha o retorno em { ok: true }", async () => {
    expect(await runAction(async () => 42)).toEqual({ ok: true, data: 42 });
  });

  test("converte DomainError em falha com status e issues", async () => {
    const issues = [{ path: "hours", message: "Obrigatório" }];
    const result = await runAction(async () => {
      throw unprocessable("Validação falhou.", issues);
    });
    expect(result).toEqual({
      ok: false,
      error: "Validação falhou.",
      status: 422,
      issues,
    });
  });

  test("mascara erros inesperados como 500", async () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const result = await runAction(async () => {
        throw new Error("detalhe interno do banco");
      });
      expect(result).toEqual({
        ok: false,
        error: "Erro interno do servidor.",
        status: 500,
      });
    } finally {
      console.error = originalError;
    }
  });
});

async function statusOf(promise: Promise<unknown>) {
  try {
    await promise;
    return 200;
  } catch (error) {
    if (error instanceof DomainError) return error.status;
    throw error;
  }
}

describe("guards de autorização", () => {
  test("sem cookie de sessão → 401", async () => {
    expect(await statusOf(requireStudent())).toBe(401);
    expect(await statusOf(requireAdmin())).toBe(401);
  });

  test("sessão expirada no Redis → 401", async () => {
    fake.sessionCookie = "abc"; // cookie presente, mas sem sessão no Redis
    expect(await statusOf(requireStudent())).toBe(401);
  });

  test("admin não acessa rotas de aluno e vice-versa → 403", async () => {
    signIn({ sub: "admin-1", role: "admin" });
    expect(await statusOf(requireStudent())).toBe(403);

    signIn({ sub: "student-1", role: "student" });
    expect(await statusOf(requireAdmin())).toBe(403);
  });

  test("admin aprovado com a permissão exigida passa", async () => {
    signIn({ sub: "admin-1", role: "admin" });
    stub({ "user.findUnique": adminUser() });

    const context = await requireAdmin("canManageComplementar");
    expect(context.admin.permissions.canManageComplementar).toBe(true);
  });

  test("admin sem a permissão exigida → 403", async () => {
    signIn({ sub: "admin-1", role: "admin" });
    stub({ "user.findUnique": adminUser() });
    expect(await statusOf(requireAdmin("canManageUsers"))).toBe(403);
  });

  test("admin ainda não aprovado no banco → 403 (mesmo com sessão de admin)", async () => {
    signIn({ sub: "admin-1", role: "admin" });
    stub({ "user.findUnique": adminUser({ accessStatus: "PENDING" }) });
    expect(await statusOf(requireAdmin())).toBe(403);
  });

  test("usuário rebaixado para aluno no banco → 403", async () => {
    signIn({ sub: "admin-1", role: "admin" });
    stub({ "user.findUnique": adminUser({ role: "STUDENT" }) });
    expect(await statusOf(requireAdmin())).toBe(403);
  });
});
