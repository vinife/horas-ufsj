import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { callsTo, fake, resetFakes, stub } from "@/lib/server/testing/setup";

const { DEMO_ACCOUNTS, ensureDemoUser, isDemoLoginEnabled, startDemoSession } = await import("./demo-login");
const { demoLoginKindSchema } = await import("@/lib/schemas/auth.schema");

const ALL = {
  canManageComplementar: true,
  canManageExtensao: true,
  canManageEstagio: true,
  canManageUsers: true,
  canViewAuditLog: true,
};

const original = process.env.DEMO_LOGIN;
beforeEach(resetFakes);
afterEach(() => {
  if (original === undefined) delete process.env.DEMO_LOGIN;
  else process.env.DEMO_LOGIN = original;
});

describe("isDemoLoginEnabled", () => {
  test("desligado sem a variável ou com qualquer valor que não seja true", () => {
    delete process.env.DEMO_LOGIN;
    expect(isDemoLoginEnabled()).toBe(false);
    process.env.DEMO_LOGIN = "false";
    expect(isDemoLoginEnabled()).toBe(false);
    process.env.DEMO_LOGIN = "1";
    expect(isDemoLoginEnabled()).toBe(false);
    process.env.DEMO_LOGIN = "true";
    expect(isDemoLoginEnabled()).toBe(true);
  });
});

describe("demoLoginKindSchema", () => {
  test("aceita só aluno e administrador", () => {
    expect(demoLoginKindSchema.safeParse("student").success).toBe(true);
    expect(demoLoginKindSchema.safeParse("admin").success).toBe(true);
    expect(demoLoginKindSchema.safeParse("superadmin").success).toBe(false);
  });
});

describe("ensureDemoUser", () => {
  test("cria a conta de admin aprovada, com todas as permissões, e audita na mesma transação", async () => {
    stub({ "user.findUnique": null, "user.create": { id: "demo-admin" } });
    const user = await ensureDemoUser("admin");

    expect(user).toEqual({ id: "demo-admin" });
    expect(callsTo("user.create")[0].data).toMatchObject({
      email: DEMO_ACCOUNTS.admin.email,
      role: "ADMIN",
      accessStatus: "APPROVED",
      ...ALL,
    });
    expect(fake.transactions).toEqual([["user.findUnique", "user.create", "auditLog.create"]]);
    expect(callsTo("auditLog.create")[0].data).toMatchObject({
      action: "user.create",
      entityId: "demo-admin",
      metadata: { origin: "demo-login", role: "ADMIN" },
    });
  });

  test("conta existente é restaurada (aprovada, sem permissões de admin no aluno) sem novo evento", async () => {
    stub({ "user.findUnique": { id: "demo-aluno" }, "user.update": { id: "demo-aluno" } });
    await ensureDemoUser("student");

    expect(callsTo("user.update")[0]).toMatchObject({
      where: { id: "demo-aluno" },
      data: { role: "STUDENT", accessStatus: "APPROVED", canManageUsers: false },
    });
    expect(callsTo("auditLog.create")).toEqual([]);
  });
});

describe("startDemoSession", () => {
  test("aluno: sessão de aluno com provedor demo e login na auditoria", async () => {
    stub({ "user.findUnique": { id: "demo-aluno" }, "user.update": { id: "demo-aluno" } });
    const result = await startDemoSession("student");

    expect(result.redirectTo).toBe("/student");
    expect(fake.createdSessions).toEqual([
      expect.objectContaining({ sub: "demo-aluno", role: "student", provider: "demo" }),
    ]);
    expect(callsTo("auditLog.create")[0].data).toMatchObject({
      action: "auth.login.success",
      entityId: "demo-aluno",
      metadata: { provider: "demo", role: "student" },
    });
  });

  test("administrador: sessão com todas as permissões e redirect para /admin", async () => {
    stub({ "user.findUnique": { id: "demo-admin" }, "user.update": { id: "demo-admin" } });
    const result = await startDemoSession("admin");

    expect(result.redirectTo).toBe("/admin");
    expect(fake.createdSessions[0]).toMatchObject({ role: "admin", provider: "demo", permissions: ALL });
  });
});
