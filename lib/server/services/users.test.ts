import { beforeEach, describe, expect, test } from "bun:test";
import { callsTo, resetFakes, stub } from "@/lib/server/testing/setup";

const { DomainError } = await import("../errors");
const { updateUserAccess } = await import("./users");

const manager = {
  id: "admin-1",
  role: "ADMIN",
  accessStatus: "APPROVED",
  canManageComplementar: true,
  canManageExtensao: false,
  canManageEstagio: false,
  canManageUsers: true,
};

function echoUpdate(args: { data: Record<string, unknown> }) {
  return {
    ...manager,
    name: "Prof",
    email: "prof@ufsj.edu.br",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...args.data,
  };
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error("esperava um DomainError");
}

beforeEach(() => {
  resetFakes();
  stub({ "user.findUnique": manager, "user.update": echoUpdate });
});

describe("gestão de acesso de usuários", () => {
  test("usuário inexistente → 404", async () => {
    stub({ "user.findUnique": null });
    const error = await failure(updateUserAccess({ userId: "x", status: "APPROVED" }));
    expect(error.status).toBe(404);
  });

  describe("nunca deixa o sistema sem gestor de usuários", () => {
    const cases = {
      "recusar o último gestor": { status: "REJECTED" as const },
      "rebaixar o último gestor para aluno": {
        status: "APPROVED" as const,
        role: "STUDENT" as const,
      },
      "tirar a permissão do último gestor": {
        status: "APPROVED" as const,
        canManageUsers: false,
      },
    };

    for (const [name, input] of Object.entries(cases)) {
      test(`${name} é bloqueado`, async () => {
        stub({ "user.count": 0 });
        const error = await failure(updateUserAccess({ userId: "admin-1", ...input }));
        expect(error.message).toContain("ao menos um administrador");
        expect(callsTo("user.update")).toEqual([]);
      });
    }

    test("permitido quando existe outro gestor aprovado", async () => {
      stub({ "user.count": 1 });
      const updated = await updateUserAccess({ userId: "admin-1", status: "REJECTED" });
      expect(updated.accessStatus).toBe("REJECTED");
      expect(callsTo("user.count")[0].where).toMatchObject({
        id: { not: "admin-1" },
        role: "ADMIN",
        accessStatus: "APPROVED",
        canManageUsers: true,
      });
    });
  });

  test("rebaixar para aluno zera todas as permissões", async () => {
    stub({ "user.count": 1 });
    const updated = await updateUserAccess({
      userId: "admin-1",
      status: "APPROVED",
      role: "STUDENT",
      canManageEstagio: true,
    });
    expect(updated.role).toBe("STUDENT");
    expect(updated.permissions).toEqual({
      canManageComplementar: false,
      canManageExtensao: false,
      canManageEstagio: false,
      canManageUsers: false,
      canViewAuditLog: false,
    });
  });

  test("campos de permissão omitidos mantêm o valor atual", async () => {
    const updated = await updateUserAccess({
      userId: "admin-1",
      status: "APPROVED",
      canManageEstagio: true,
    });
    expect(updated.permissions).toEqual({
      canManageComplementar: true,
      canManageExtensao: false,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog: false,
    });
    expect(callsTo("user.count")).toEqual([]);
  });

  test("registra a data da revisão", async () => {
    await updateUserAccess({ userId: "admin-1", status: "APPROVED" });
    expect(callsTo("user.update")[0].data.reviewedAt).toBeInstanceOf(Date);
  });

  describe("auditoria", () => {
    test("mudança só de permissão vira user.permission.update", async () => {
      await updateUserAccess({ userId: "admin-1", status: "APPROVED", role: "ADMIN", canManageEstagio: true });
      const [event] = callsTo("auditLog.create").map((args) => args.data);
      expect(event).toMatchObject({ action: "user.permission.update", entityType: "User", entityId: "admin-1" });
      expect(event.changes).toEqual({ canManageEstagio: { before: false, after: true } });
    });

    test("bloquear o acesso vira user.access.update com o motivo", async () => {
      stub({ "user.count": 1 });
      await updateUserAccess({ userId: "admin-1", status: "REJECTED", reason: "Saiu da coordenação" });
      const [event] = callsTo("auditLog.create").map((args) => args.data);
      expect(event.action).toBe("user.access.update");
      expect(event.changes.accessStatus).toEqual({ before: "APPROVED", after: "REJECTED" });
      expect(event.metadata).toEqual({ reason: "Saiu da coordenação" });
    });
  });
});
