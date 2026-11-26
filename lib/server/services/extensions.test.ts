import { beforeEach, describe, expect, test } from "bun:test";
import type { SessionPayload } from "@/lib/session";
import {
  callsTo,
  fake,
  resetFakes,
  stub,
} from "@/lib/server/testing/setup";

const { DomainError } = await import("../errors");
const {
  assertCanUploadExtensionCertificate,
  createExtensionProject,
  resubmitExtensionProject,
  reviewExtensionCertificate,
  reviewExtensionProject,
  uploadExtensionCertificate,
} = await import("./extensions");

const session: SessionPayload = {
  sub: "student-1",
  role: "student",
  provider: "institucional",
  name: "Ana",
};
const now = new Date("2026-03-01T12:00:00Z");

const form = {
  title: "Robótica nas escolas",
  coordinatorName: "Profa. Maria",
  coordinatorEmail: "maria@ufsj.edu.br",
  coordinatorInstitution: "UFSJ",
  workPlan: "Oficinas semanais",
};

function project(overrides: Record<string, unknown> = {}) {
  return {
    id: "proj-1",
    userId: "student-1",
    ...form,
    status: "PENDING",
    feedback: null,
    createdAt: now,
    updatedAt: now,
    certificate: null,
    user: { name: "Ana", email: "ana@aluno.ufsj.edu.br" },
    ...overrides,
  };
}

function certificate(overrides: Record<string, unknown> = {}) {
  return {
    id: "cert-1",
    status: "PENDING",
    hours: null,
    feedback: null,
    createdAt: now,
    ...overrides,
  };
}

const pdf = new File([new Uint8Array(10)], "cert.pdf", { type: "application/pdf" });

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error("esperava um DomainError");
}

beforeEach(resetFakes);

describe("projeto de extensão (aluno)", () => {
  test("cria o projeto pendente e avisa o coordenador por e-mail", async () => {
    stub({ "extensionProject.create": (args: { data: Record<string, unknown> }) => project(args.data) });
    const created = await createExtensionProject(session, form);
    expect(created.status).toBe("PENDING");
    expect(callsTo("extensionProject.create")[0].data.userId).toBe("student-1");
    expect(fake.emails.map((email) => email.to)).toEqual(["maria@ufsj.edu.br"]);
  });

  test("não reenvia projeto de outro aluno", async () => {
    stub({ "extensionProject.findUnique": project({ userId: "outro" }) });
    const error = await failure(resubmitExtensionProject("student-1", "proj-1", form));
    expect(error.status).toBe(404);
  });

  test("só projetos recusados podem ser corrigidos e reenviados", async () => {
    stub({ "extensionProject.findUnique": project({ status: "ACTIVE" }) });
    const error = await failure(resubmitExtensionProject("student-1", "proj-1", form));
    expect(error.status).toBe(409);
  });

  test("reenvio volta para PENDING e limpa o motivo da recusa", async () => {
    stub({
      "extensionProject.findUnique": project({ status: "REJECTED", feedback: "x" }),
      "extensionProject.update": (args: { data: Record<string, unknown> }) => project(args.data),
    });
    const updated = await resubmitExtensionProject("student-1", "proj-1", form);
    expect(updated.status).toBe("PENDING");
    expect(updated.feedback).toBeNull();
  });
});

describe("certificado de extensão (aluno)", () => {
  test("só depois que o projeto for aprovado", async () => {
    stub({ "extensionProject.findUnique": project({ status: "PENDING" }) });
    const error = await failure(assertCanUploadExtensionCertificate("student-1", "proj-1"));
    expect(error.status).toBe(409);
  });

  test("projeto de outro aluno → 404", async () => {
    stub({ "extensionProject.findUnique": project({ userId: "outro", status: "ACTIVE" }) });
    const error = await failure(assertCanUploadExtensionCertificate("student-1", "proj-1"));
    expect(error.status).toBe(404);
  });

  test("não aceita segundo certificado pendente ou aprovado", async () => {
    for (const status of ["PENDING", "APPROVED"]) {
      stub({
        "extensionProject.findUnique": project({
          status: "ACTIVE",
          certificate: certificate({ status }),
        }),
      });
      const error = await failure(
        assertCanUploadExtensionCertificate("student-1", "proj-1"),
      );
      expect(error.status).toBe(409);
    }
  });

  test("aceita novo certificado quando o anterior foi recusado", async () => {
    stub({
      "extensionProject.findUnique": project({
        status: "ACTIVE",
        certificate: certificate({ status: "REJECTED" }),
      }),
    });
    const found = await assertCanUploadExtensionCertificate("student-1", "proj-1");
    expect(found.id).toBe("proj-1");
  });

  test("bloqueia quando o limite de horas de extensão foi atingido", async () => {
    stub({
      "certificate.aggregate": { _sum: { hours: 330 } },
    });
    const error = await failure(
      uploadExtensionCertificate(session, project({ status: "ACTIVE" }) as never, pdf),
    );
    expect(error.message).toContain("Limite de 330h");
    expect(fake.driveUploads).toEqual([]);
  });

  test("novo arquivo descarta a análise anterior da IA e volta para a fila", async () => {
    const active = project({
      status: "ACTIVE",
      certificate: certificate({ status: "REJECTED" }),
    });
    stub({
      "certificate.aggregate": { _sum: { hours: 0 } },
      "certificate.update": { id: "cert-1" },
      "extensionProject.findUniqueOrThrow": active,
    });
    await uploadExtensionCertificate(session, active as never, pdf);

    const [{ data }] = callsTo("certificate.update");
    expect(data).toMatchObject({
      status: "PENDING",
      hours: null,
      aiStatus: "QUEUED",
      aiDecision: "PENDING",
      aiSuggestedHours: null,
    });
    expect(fake.enqueuedCertificates).toEqual(["cert-1"]);
  });
});

describe("avaliação de extensão (professor)", () => {
  test("proposta já avaliada não pode ser avaliada de novo", async () => {
    stub({ "extensionProject.findUnique": project({ status: "ACTIVE" }) });
    const error = await failure(reviewExtensionProject("proj-1", { decision: "allow" }));
    expect(error.status).toBe(409);
  });

  test("aprovar a proposta ativa o projeto", async () => {
    stub({
      "extensionProject.findUnique": project(),
      "extensionProject.update": (args: { data: Record<string, unknown> }) => project(args.data),
    });
    const updated = await reviewExtensionProject("proj-1", { decision: "allow" });
    expect(updated.status).toBe("ACTIVE");
    expect(fake.emails).toHaveLength(1);
  });

  test("recusar a proposta grava o motivo", async () => {
    stub({
      "extensionProject.findUnique": project(),
      "extensionProject.update": (args: { data: Record<string, unknown> }) => project(args.data),
    });
    const updated = await reviewExtensionProject("proj-1", {
      decision: "deny",
      commentary: " Sem plano de trabalho ",
    });
    expect(updated.status).toBe("REJECTED");
    expect(updated.feedback).toBe("Sem plano de trabalho");
  });

  test("certificado já avaliado → 409", async () => {
    stub({
      "extensionProject.findUnique": project({
        status: "ACTIVE",
        certificate: certificate({ status: "APPROVED" }),
      }),
    });
    const error = await failure(
      reviewExtensionCertificate("proj-1", { decision: "allow", hours: 60 }),
    );
    expect(error.status).toBe(409);
  });

  test("aprovar o certificado conclui o projeto na mesma transação", async () => {
    const active = project({ status: "ACTIVE", certificate: certificate() });
    stub({
      "extensionProject.findUnique": active,
      "extensionProject.findUniqueOrThrow": { ...active, status: "COMPLETED" },
    });
    await reviewExtensionCertificate("proj-1", { decision: "allow", hours: 60 });

    // Certificado, projeto e auditoria na mesma transação.
    expect(fake.transactions).toEqual([
      ["certificate.update", "extensionProject.update", "auditLog.create"],
    ]);
    expect(callsTo("auditLog.create")[0].data).toMatchObject({
      action: "extension.certificate.review",
      entityType: "ExtensionProject",
      entityId: "proj-1",
      metadata: { decision: "allow" },
    });
    expect(callsTo("certificate.update")[0].data).toMatchObject({
      status: "APPROVED",
      hours: 60,
    });
    expect(callsTo("extensionProject.update")[0].data).toEqual({ status: "COMPLETED" });
    expect(fake.milestoneChecks).toEqual(["student-1"]);
  });

  test("recusar o certificado mantém o projeto ativo", async () => {
    const active = project({ status: "ACTIVE", certificate: certificate() });
    stub({
      "extensionProject.findUnique": active,
      "extensionProject.findUniqueOrThrow": active,
    });
    await reviewExtensionCertificate("proj-1", {
      decision: "deny",
      hours: 0,
      commentary: "Sem assinatura",
    });
    expect(callsTo("extensionProject.update")).toEqual([]);
    expect(callsTo("certificate.update")[0].data).toEqual({
      status: "REJECTED",
      feedback: "Sem assinatura",
    });
    expect(fake.milestoneChecks).toEqual([]);
  });
});
