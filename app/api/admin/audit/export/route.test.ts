import { beforeEach, describe, expect, test } from "bun:test";
import { callsTo, fake, resetFakes, signIn, stub } from "@/lib/server/testing/setup";

const { GET } = await import("./route");

const row = {
  id: "a1",
  seq: BigInt(7),
  occurredAt: new Date("2026-11-26T15:00:00Z"),
  actorType: "user",
  actorId: "admin-1",
  actorLabel: "Prof. Ana",
  action: "certificate.review",
  entityType: "Certificate",
  entityId: "c1",
  changes: { status: { before: "PENDING", after: "APPROVED" } },
  metadata: null,
  ip: "200.1.2.3",
  userAgent: "Firefox",
  requestId: "req-1",
  outcome: "success",
  prevHash: "p",
  hash: "h",
};

function admin(canViewAuditLog: boolean) {
  signIn({ sub: "admin-1", role: "admin" });
  stub({
    "user.findUnique": {
      id: "admin-1",
      role: "ADMIN",
      accessStatus: "APPROVED",
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog,
    },
  });
}

beforeEach(resetFakes);

describe("exportação CSV da auditoria", () => {
  test("sem sessão → 401 e acesso negado registrado", async () => {
    const response = await GET(new Request("http://x/api/admin/audit/export"));
    expect(response.status).toBe(401);
    expect(callsTo("auditLog.create")[0].data).toMatchObject({ action: "access.denied", outcome: "denied" });
    expect(callsTo("auditLog.findMany")).toEqual([]);
  });

  test("sem canViewAuditLog → 403, mesmo com todas as outras permissões", async () => {
    admin(false);
    const response = await GET(new Request("http://x/api/admin/audit/export"));
    expect(response.status).toBe(403);
    expect(callsTo("auditLog.findMany")).toEqual([]);
  });

  test("com a permissão: CSV com os filtros e a exportação auditada", async () => {
    admin(true);
    stub({ "auditLog.findMany": (args: { where: { seq?: unknown } }) => (args.where.seq ? [] : [row]) });
    const response = await GET(new Request("http://x/api/admin/audit/export?action=certificate&outcome=success"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    const text = await response.text();
    expect(text.split("\r\n")).toHaveLength(3); // cabeçalho + 1 linha + final
    expect(text).toContain("Prof. Ana");
    expect(callsTo("auditLog.findMany")[0].where).toMatchObject({ action: { startsWith: "certificate" }, outcome: "success" });
    expect(fake.transactions[0]).toEqual(["auditLog.create"]);
    expect(callsTo("auditLog.create")[0].data).toMatchObject({
      action: "audit.export",
      actorId: "admin-1",
      metadata: { format: "csv", filters: { action: "certificate", outcome: "success" } },
    });
  });

  test("filtro inválido → 422", async () => {
    admin(true);
    const response = await GET(new Request("http://x/api/admin/audit/export?from=ontem"));
    expect(response.status).toBe(422);
  });
});
