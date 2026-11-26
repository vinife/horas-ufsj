import { beforeEach, describe, expect, test } from "bun:test";
import type { SessionPayload } from "@/lib/session";
import {
  callsTo,
  fake,
  resetFakes,
  settingDefaults,
  stub,
} from "@/lib/server/testing/setup";

const { DomainError } = await import("../errors");
const {
  createStudentUpload,
  deleteStudentUpload,
  enqueueCertificateOrFlag,
  reviewComplementarCertificate,
} = await import("./uploads");

const session: SessionPayload = {
  sub: "student-1",
  role: "student",
  provider: "institucional",
  name: "Ana",
};

function pdf(name = "certificado.pdf") {
  return new File([new Uint8Array(10)], name, { type: "application/pdf" });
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

beforeEach(resetFakes);

describe("envio de certificado complementar", () => {
  beforeEach(() => {
    stub({
      "certificate.aggregate": { _sum: { hours: 100 } },
      "certificate.create": (args: { data: Record<string, unknown> }) => ({
        id: "cert-1",
        ...args.data,
      }),
    });
  });

  test("salva como PENDING no nome do aluno e enfileira para a IA", async () => {
    const created = await createStudentUpload(session, { file: pdf() });

    expect(created.id).toBe("cert-1");
    const [{ data }] = callsTo("certificate.create");
    expect(data).toMatchObject({
      title: "certificado",
      status: "PENDING",
      userId: "student-1",
      certificatetype: "COMPLEMENTAR",
      fileId: "drive-1",
    });
    expect(fake.enqueuedCertificates).toEqual(["cert-1"]);
  });

  test("a soma de horas usadas é do próprio aluno e ignora os recusados", async () => {
    await createStudentUpload(session, { file: pdf() });
    const [{ where }] = callsTo("certificate.aggregate");
    expect(where).toMatchObject({
      userId: "student-1",
      status: { not: "REJECTED" },
    });
  });

  test("bloqueia o envio quando o limite de horas já foi atingido", async () => {
    stub({ "certificate.aggregate": { _sum: { hours: 270 } } });
    const error = await failure(createStudentUpload(session, { file: pdf() }));
    expect(error.message).toContain("Limite de 270h");
    expect(fake.driveUploads).toEqual([]);
    expect(callsTo("certificate.create")).toEqual([]);
  });

  test("limite mal configurado é erro do servidor", async () => {
    fake.settings.hours = { ...settingDefaults("hours"), complementarLimit: 0 };
    const error = await failure(createStudentUpload(session, { file: pdf() }));
    expect(error.status).toBe(500);
  });

  test("se a fila recusar, a análise da IA é marcada como falha", async () => {
    fake.enqueueAccepted = false;
    const originalError = console.error;
    console.error = () => {};
    try {
      await enqueueCertificateOrFlag("cert-9");
    } finally {
      console.error = originalError;
    }
    expect(callsTo("certificate.update")).toEqual([
      expect.objectContaining({
        where: { id: "cert-9" },
        data: expect.objectContaining({ aiStatus: "FAILED" }),
      }),
    ]);
  });
});

describe("exclusão de certificado pelo aluno", () => {
  const pending = {
    id: "cert-1",
    fileId: "drive-abc",
    fileUrl: "",
    status: "PENDING",
  };

  test("só procura certificados do próprio aluno (outro aluno → 404)", async () => {
    const error = await failure(deleteStudentUpload("student-1", "cert-de-outro"));
    expect(error.status).toBe(404);
    expect(callsTo("certificate.findFirst")[0].where).toMatchObject({
      id: "cert-de-outro",
      userId: "student-1",
    });
  });

  test("remove do Drive e do banco", async () => {
    stub({ "certificate.findFirst": pending });
    await deleteStudentUpload("student-1", "cert-1");
    expect(fake.driveRemovals).toEqual(["drive-abc"]);
    expect(callsTo("certificate.delete")).toEqual([{ where: { id: "cert-1" } }]);
  });

  test("certificado aprovado não pode ser excluído", async () => {
    stub({ "certificate.findFirst": { ...pending, status: "APPROVED" } });
    const error = await failure(deleteStudentUpload("student-1", "cert-1"));
    expect(error.message).toContain("aprovados não podem ser excluídos");
    expect(callsTo("certificate.delete")).toEqual([]);
  });

  test("falha no Drive mantém o registro no banco", async () => {
    stub({ "certificate.findFirst": pending });
    fake.driveRemoveError = new Error("quota");
    const error = await failure(deleteStudentUpload("student-1", "cert-1"));
    expect(error.status).toBe(500);
    expect(callsTo("certificate.delete")).toEqual([]);
  });
});

describe("avaliação de certificado complementar (RF09, RF13)", () => {
  const current = {
    id: "cert-1",
    userId: "student-1",
    title: "Monitoria de Cálculo",
    user: { email: "ana@aluno.ufsj.edu.br", name: "Ana" },
  };

  beforeEach(() => {
    stub({
      "certificate.findFirst": current,
      "certificate.aggregate": { _sum: { hours: 150 } },
      "certificate.update": (args: { data: Record<string, unknown> }) => ({
        id: "cert-1",
        ...args.data,
      }),
    });
  });

  test("certificado inexistente → 404", async () => {
    stub({ "certificate.findFirst": null });
    const error = await failure(
      reviewComplementarCertificate("x", { decision: "deny", hours: 0, commentary: "x" }),
    );
    expect(error.status).toBe(404);
  });

  test("aprovar exige o tipo de horas", async () => {
    const error = await failure(
      reviewComplementarCertificate("cert-1", { decision: "allow", hours: 10 }),
    );
    expect(error.status).toBe(422);
    expect(callsTo("certificate.update")).toEqual([]);
  });

  test("impede aprovar acima do limite da categoria", async () => {
    // MONITORIA tem limite de 180h; já há 150h aprovadas.
    const error = await failure(
      reviewComplementarCertificate("cert-1", {
        decision: "allow",
        hours: 40,
        complementarHourType: "MONITORIA",
      }),
    );
    expect(error.status).toBe(422);
    expect(error.message).toContain("Limite de 180h");
    expect(error.message).toContain("já aprovadas: 150h");
    expect(callsTo("certificate.update")).toEqual([]);
  });

  test("aprova até exatamente o limite da categoria", async () => {
    const updated = await reviewComplementarCertificate("cert-1", {
      decision: "allow",
      hours: 30,
      complementarHourType: "MONITORIA",
    });
    expect(updated.status).toBe("APPROVED");
    expect(callsTo("certificate.aggregate")[0].where).toMatchObject({
      userId: "student-1",
      complementarHourType: "MONITORIA",
      status: "APPROVED",
    });
  });

  test("avaliação e auditoria na mesma transação, com antes → depois", async () => {
    stub({ "certificate.findFirst": { ...current, status: "PENDING", hours: null, feedback: null, complementarHourType: null } });
    await reviewComplementarCertificate("cert-1", {
      decision: "deny",
      hours: 0,
      commentary: "Certificado sem assinatura",
    });
    expect(fake.transactions).toEqual([["certificate.update", "auditLog.create"]]);
    const [event] = callsTo("auditLog.create").map((args) => args.data);
    expect(event).toMatchObject({
      action: "certificate.review",
      entityType: "Certificate",
      entityId: "cert-1",
      metadata: { decision: "deny", studentId: "student-1" },
    });
    expect(event.changes).toEqual({
      status: { before: "PENDING", after: "REJECTED" },
      hours: { before: null, after: 0 },
      feedback: { before: null, after: "Certificado sem assinatura" },
    });
  });

  test("categoria sem limite aprova sem consultar o total", async () => {
    await reviewComplementarCertificate("cert-1", {
      decision: "allow",
      hours: 120,
      complementarHourType: "INICIACAO_CIENTIFICA",
    });
    expect(callsTo("certificate.aggregate")).toEqual([]);
  });

  test("aprovar avisa o aluno por e-mail e confere os marcos de horas", async () => {
    await reviewComplementarCertificate("cert-1", {
      decision: "allow",
      hours: 10,
      complementarHourType: "MONITORIA",
    });
    expect(fake.emails).toHaveLength(1);
    expect(fake.emails[0].to).toBe("ana@aluno.ufsj.edu.br");
    expect(fake.milestoneChecks).toEqual(["student-1"]);
  });

  test("recusar grava o motivo, não exige tipo e não confere marcos", async () => {
    const updated = await reviewComplementarCertificate("cert-1", {
      decision: "deny",
      hours: 0,
      commentary: "  Certificado ilegível  ",
    });
    expect(updated.status).toBe("REJECTED");
    expect(updated.feedback).toBe("Certificado ilegível");
    expect(callsTo("certificate.update")[0].data).not.toHaveProperty(
      "complementarHourType",
    );
    expect(fake.milestoneChecks).toEqual([]);
    expect(fake.emails[0].html).toContain("Certificado ilegível");
  });

  test("aluno sem e-mail não recebe aviso", async () => {
    stub({ "certificate.findFirst": { ...current, user: { email: null, name: null } } });
    await reviewComplementarCertificate("cert-1", {
      decision: "deny",
      hours: 0,
      commentary: "x",
    });
    expect(fake.emails).toEqual([]);
  });
});
