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
  createInternship,
  finalizeInternship,
  findInternshipForDocumentUpload,
  resubmitInternship,
  reviewInternshipDocument,
  reviewInternshipSubmission,
  setInternshipHours,
  uploadInternshipDocument,
} = await import("./internships");

// O service usa a data atual; as datas do estágio são relativas a hoje
// (meia-noite UTC, como as vindas de <input type="date">).
function daysFromToday(days: number) {
  const now = new Date();
  return new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days),
  );
}

const session: SessionPayload = {
  sub: "student-1",
  role: "student",
  provider: "institucional",
  name: "Ana",
};
const user = { id: "student-1", name: "Ana", email: "ana@aluno.ufsj.edu.br" };
const created = new Date("2026-01-01T00:00:00Z");
const pdf = new File([new Uint8Array(10)], "termo.pdf", { type: "application/pdf" });

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    internshipId: "int-1",
    kind: "INITIAL",
    company: null,
    supervisor: null,
    start: null,
    end: null,
    fileUrl: "",
    fileId: "",
    status: "PENDING",
    feedback: null,
    reviewedAt: null,
    createdAt: created,
    files: [],
    ...overrides,
  };
}

function internship(overrides: Record<string, unknown> = {}) {
  return {
    id: "int-1",
    userId: "student-1",
    status: "ACTIVE",
    company: "Empresa",
    supervisor: "Supervisor",
    start: daysFromToday(-200),
    end: daysFromToday(20),
    finalizedAt: null,
    feedback: null,
    createdAt: created,
    submissions: [submission({ status: "APPROVED" })],
    documents: [],
    certificate: null,
    user,
    ...overrides,
  };
}

/** `findUnique`/`update` devolvem o estágio com os dados alterados. */
function echoInternship(base: Record<string, unknown>) {
  return (args: { data?: Record<string, unknown> } = {}) => ({
    ...base,
    ...(args?.data ?? {}),
  });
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

describe("envio do termo de compromisso (aluno)", () => {
  test("não permite um segundo estágio em andamento", async () => {
    stub({ "internship.findFirst": { id: "int-1" } });
    const error = await failure(createInternship(session, pdf));
    expect(error.status).toBe(409);
    expect(fake.driveUploads).toEqual([]);
  });

  test("cria estágio PENDING com a versão 1 do termo", async () => {
    stub({
      "internship.create": { id: "int-1" },
      "internship.findUniqueOrThrow": internship({
        status: "PENDING",
        submissions: [submission()],
      }),
    });
    const result = await createInternship(session, pdf);
    expect(result.status).toBe("PENDING");
    expect(fake.driveUploads).toEqual(["Termo-de-Compromisso_v1-enviado-aluno.pdf"]);
    expect(callsTo("internshipSubmission.create")[0].data).toMatchObject({
      kind: "INITIAL",
      status: "PENDING",
    });
    expect(fake.transactions).toHaveLength(1);
  });
});

describe("reenvio e Termo Aditivo (aluno)", () => {
  test("estágio finalizado não pode ser editado", async () => {
    stub({ "internship.findFirst": internship({ status: "COMPLETED" }) });
    const error = await failure(resubmitInternship(session, pdf));
    expect(error.status).toBe(409);
  });

  test("aditivo fora da janela de 4 a 2 semanas é recusado (Art. 4º I)", async () => {
    stub({ "internship.findFirst": internship({ end: daysFromToday(60) }) });
    const error = await failure(resubmitInternship(session, pdf));
    expect(error.status).toBe(409);
    expect(error.message).toContain("Termo Aditivo só pode ser enviado entre");
    expect(fake.driveUploads).toEqual([]);
  });

  test("aditivo dentro da janela abre nova submissão e volta para PENDING", async () => {
    const active = internship({ end: daysFromToday(20) });
    stub({
      "internship.findFirst": active,
      "internshipSubmission.count": 0,
      "internship.update": echoInternship(active),
    });
    const result = await resubmitInternship(session, pdf);
    expect(result.status).toBe("PENDING");
    expect(callsTo("internshipSubmission.create")[0].data.kind).toBe("EXTENSION");
    expect(fake.driveUploads[0]).toStartWith("Termo-Aditivo");
  });

  test("termo recusado recebe nova versão na mesma submissão", async () => {
    const rejected = internship({
      status: "REJECTED",
      submissions: [submission({ status: "REJECTED", feedback: "Sem assinatura" })],
    });
    stub({
      "internship.findFirst": rejected,
      "internshipSubmissionFile.aggregate": { _max: { version: 1 } },
      "internship.update": echoInternship(rejected),
    });
    const result = await resubmitInternship(session, pdf);
    expect(result.status).toBe("PENDING");
    expect(fake.driveUploads).toEqual(["Termo-de-Compromisso_v2-reenviado-aluno.pdf"]);
    const [{ data }] = callsTo("internshipSubmission.update");
    expect(data).toMatchObject({ status: "PENDING", feedback: null });
    expect(data.files.create.version).toBe(2);
    expect(callsTo("internshipSubmission.create")).toEqual([]);
  });
});

describe("documentos do estágio (Art. 5º)", () => {
  test("sem estágio → 404", async () => {
    const error = await failure(findInternshipForDocumentUpload("student-1"));
    expect(error.status).toBe(404);
    expect(callsTo("internship.findFirst")[0].where).toEqual({ userId: "student-1" });
  });

  test("relatório final antes do término é recusado", async () => {
    const error = await failure(
      uploadInternshipDocument(session, internship() as never, "FINAL_REPORT", pdf),
    );
    expect(error.status).toBe(409);
    expect(fake.driveUploads).toEqual([]);
  });

  test("relatório final após concluir o estágio é aceito", async () => {
    stub({
      "internshipDocument.create": (args: { data: Record<string, unknown> }) => ({
        id: "doc-1",
        feedback: null,
        reviewedAt: null,
        createdAt: created,
        ...args.data,
      }),
    });
    const document = await uploadInternshipDocument(
      session,
      internship({ status: "COMPLETED" }) as never,
      "FINAL_REPORT",
      pdf,
    );
    expect(document).toMatchObject({ kind: "FINAL_REPORT", status: "PENDING" });
  });

  test("avaliar documento de outro estágio → 404", async () => {
    stub({ "internshipDocument.findUnique": { id: "doc-1", internshipId: "outro" } });
    const error = await failure(
      reviewInternshipDocument("int-1", "doc-1", { decision: "allow" }),
    );
    expect(error.status).toBe(404);
  });

  test("recusar documento grava o motivo e avisa o aluno", async () => {
    stub({
      "internshipDocument.findUnique": {
        id: "doc-1",
        internshipId: "int-1",
        kind: "FINAL_REPORT",
      },
      "internship.findUnique": internship({ status: "COMPLETED" }),
    });
    await reviewInternshipDocument("int-1", "doc-1", {
      decision: "deny",
      commentary: "Falta assinatura",
    });
    expect(callsTo("internshipDocument.update")[0].data).toMatchObject({
      status: "REJECTED",
      feedback: "Falta assinatura",
    });
    expect(fake.emails[0].html).toContain("Falta assinatura");
  });
});

describe("avaliação do termo (professor)", () => {
  const approval = {
    decision: "allow" as const,
    file: pdf,
    company: "Nova Empresa",
    supervisor: "Novo Supervisor",
    start: daysFromToday(10),
    end: daysFromToday(200),
  };

  test("submissão já avaliada → 409", async () => {
    stub({
      "internshipSubmission.findUnique": {
        ...submission({ status: "APPROVED" }),
        internship: internship(),
      },
    });
    const error = await failure(reviewInternshipSubmission("sub-1", approval));
    expect(error.status).toBe(409);
  });

  test("aprovar o termo inicial ativa o estágio com os dados informados", async () => {
    const pending = internship({ status: "PENDING", start: null, end: null });
    stub({
      "internshipSubmission.findUnique": { ...submission(), internship: pending },
      "internshipSubmissionFile.aggregate": { _max: { version: 1 } },
      "internship.findUnique": pending,
    });
    await reviewInternshipSubmission("sub-1", approval);

    // Submissão, estágio e auditoria na mesma transação.
    expect(fake.transactions).toEqual([
      ["internshipSubmission.update", "internship.update", "auditLog.create"],
    ]);
    expect(callsTo("internship.update")[0].data).toMatchObject({
      status: "ACTIVE",
      company: "Nova Empresa",
      start: approval.start,
      end: approval.end,
    });
    const [event] = callsTo("auditLog.create").map((args) => args.data);
    expect(event).toMatchObject({
      action: "internship.submission.review",
      entityType: "Internship",
      metadata: { decision: "allow", submissionId: "sub-1" },
    });
    expect(event.changes.status).toEqual({ before: "PENDING", after: "ACTIVE" });
    expect(event.changes.company.after).toBe("Nova Empresa");
    expect(fake.driveUploads).toEqual([
      "Termo-de-Compromisso_v2-final-assinado-coordenacao.pdf",
    ]);
  });

  test("aditivo precisa estender o término (Art. 4º II)", async () => {
    const active = internship({ end: daysFromToday(20) });
    stub({
      "internshipSubmission.findUnique": {
        ...submission({ kind: "EXTENSION" }),
        internship: active,
      },
    });
    const error = await failure(
      reviewInternshipSubmission("sub-1", { ...approval, end: daysFromToday(15) }),
    );
    expect(error.status).toBe(422);
    expect(fake.driveUploads).toEqual([]);
  });

  test("aditivo aprovado preserva a data de início do estágio", async () => {
    const active = internship({ end: daysFromToday(20) });
    stub({
      "internshipSubmission.findUnique": {
        ...submission({ kind: "EXTENSION" }),
        internship: active,
      },
      "internshipSubmissionFile.aggregate": { _max: { version: 1 } },
      "internshipSubmission.count": 1,
      "internship.findUnique": active,
    });
    await reviewInternshipSubmission("sub-1", approval);
    expect(callsTo("internship.update")[0].data.start).toEqual(active.start);
    expect(callsTo("internship.update")[0].data.end).toEqual(approval.end);
  });

  test("recusar o termo inicial deixa o estágio REJECTED", async () => {
    const pending = internship({ status: "PENDING" });
    stub({
      "internshipSubmission.findUnique": { ...submission(), internship: pending },
      "internship.findUnique": pending,
    });
    await reviewInternshipSubmission("sub-1", {
      decision: "deny",
      commentary: "Falta assinatura",
    });
    expect(callsTo("internship.update")[0].data).toEqual({
      status: "REJECTED",
      feedback: "Falta assinatura",
    });
  });

  test("recusar o aditivo mantém o estágio ACTIVE", async () => {
    const pending = internship({ status: "PENDING" });
    stub({
      "internshipSubmission.findUnique": {
        ...submission({ kind: "EXTENSION" }),
        internship: pending,
      },
      "internship.findUnique": pending,
    });
    await reviewInternshipSubmission("sub-1", {
      decision: "deny",
      commentary: "Datas erradas",
    });
    expect(callsTo("internship.update")[0].data.status).toBe("ACTIVE");
  });
});

describe("finalização do estágio (professor)", () => {
  test("só estágios ativos podem ser finalizados", async () => {
    stub({ "internship.findUnique": internship({ status: "PENDING" }) });
    const error = await failure(finalizeInternship("int-1", { status: "COMPLETED" }));
    expect(error.status).toBe(409);
  });

  test("concluir antes do término é recusado", async () => {
    stub({ "internship.findUnique": internship({ end: daysFromToday(5) }) });
    const error = await failure(finalizeInternship("int-1", { status: "COMPLETED" }));
    expect(error.message).toContain("encerramento antecipado");
  });

  test("encerrar antecipadamente depois do término é recusado", async () => {
    stub({ "internship.findUnique": internship({ end: daysFromToday(-1) }) });
    const error = await failure(finalizeInternship("int-1", { status: "TERMINATED" }));
    expect(error.message).toContain("Conclua o estágio");
  });

  test("concluir a partir do término registra a data de finalização", async () => {
    const active = internship({ end: daysFromToday(0) });
    stub({
      "internship.findUnique": active,
      "internship.update": echoInternship(active),
    });
    const row = await finalizeInternship("int-1", { status: "COMPLETED" });
    expect(row.status).toBe("COMPLETED");
    expect(callsTo("internship.update")[0].data.finalizedAt).toBeInstanceOf(Date);
    expect(fake.emails).toHaveLength(1);
  });
});

describe("horas do estágio (Art. 5º II)", () => {
  const approved = (kind: string) => ({
    id: `doc-${kind}`,
    kind,
    status: "APPROVED",
    feedback: null,
    createdAt: created,
    reviewedAt: created,
  });
  const shortInternship = {
    start: daysFromToday(-100),
    end: daysFromToday(-1),
  };

  test("só estágios concluídos ou encerrados", async () => {
    stub({ "internship.findUnique": internship() });
    const error = await failure(setInternshipHours("int-1", 120));
    expect(error.status).toBe(409);
  });

  test("lista o que falta aprovar antes de definir as horas", async () => {
    stub({
      "internship.findUnique": internship({
        status: "COMPLETED",
        start: daysFromToday(-400),
        end: daysFromToday(-1),
        documents: [approved("PARTIAL_REPORT"), approved("COMPLETION_TERM")],
      }),
    });
    const error = await failure(setInternshipHours("int-1", 120));
    expect(error.message).toContain("Relatórios parciais (1/2)");
    expect(error.message).toContain("Relatório final");
    expect(error.message).not.toContain("Termo de realização");
    expect(callsTo("certificate.upsert")).toEqual([]);
  });

  test("com tudo aprovado, gera o certificado de horas complementares", async () => {
    const completed = internship({
      status: "COMPLETED",
      ...shortInternship,
      documents: [approved("COMPLETION_TERM"), approved("FINAL_REPORT")],
    });
    stub({
      "internship.findUnique": completed,
      "internshipDocument.findFirst": { fileUrl: "https://drive/final", fileId: "final" },
    });
    await setInternshipHours("int-1", 120);

    const [{ create, update }] = callsTo("certificate.upsert");
    expect(create).toMatchObject({
      userId: "student-1",
      internshipId: "int-1",
      status: "APPROVED",
      hours: 120,
      fileId: "final",
    });
    expect(update.hours).toBe(120);
    expect(callsTo("internshipDocument.findFirst")[0].where.kind).toBe("FINAL_REPORT");
    expect(fake.milestoneChecks).toEqual(["student-1"]);
  });
});
