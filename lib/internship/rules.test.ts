import { describe, expect, test } from "bun:test";
import {
  canComplete,
  canSubmitPartialReport,
  canTerminateEarly,
  countCompletedCycles,
  getCertificateChecklist,
  getDocumentIneligibilityReason,
  getEligibleDocumentKinds,
  getExtensionWindow,
  getNextPartialReportDate,
  getRequiredPartialReports,
  isCertificateReady,
  isValidExtensionEnd,
  isWithinExtensionWindow,
  type InternshipRuleInput,
} from "./rules";

function internship(
  overrides: Partial<InternshipRuleInput> = {},
): InternshipRuleInput {
  return {
    status: "ACTIVE",
    start: "2026-01-10",
    end: "2026-12-31",
    finalizedAt: null,
    documents: [],
    ...overrides,
  };
}

// Meio-dia evita que o fuso do servidor mude o dia de "hoje".
function day(iso: string) {
  return new Date(`${iso}T12:00:00`);
}

function utc(iso: string) {
  return new Date(`${iso}T00:00:00.000Z`);
}

describe("Art. 4º: janela do Termo Aditivo", () => {
  test("abre 28 dias e fecha 14 dias antes do término", () => {
    const { opensAt, closesAt } = getExtensionWindow("2026-12-31");
    expect(opensAt).toEqual(utc("2026-12-03"));
    expect(closesAt).toEqual(utc("2026-12-17"));
  });

  test("as bordas da janela são inclusivas", () => {
    expect(isWithinExtensionWindow("2026-12-31", day("2026-12-02"))).toBe(false);
    expect(isWithinExtensionWindow("2026-12-31", day("2026-12-03"))).toBe(true);
    expect(isWithinExtensionWindow("2026-12-31", day("2026-12-17"))).toBe(true);
    expect(isWithinExtensionWindow("2026-12-31", day("2026-12-18"))).toBe(false);
  });

  test("sem data de término não há janela", () => {
    expect(isWithinExtensionWindow(null, day("2026-12-10"))).toBe(false);
  });

  test("o aditivo precisa estender a data de término vigente", () => {
    expect(isValidExtensionEnd("2026-12-31", "2027-06-30")).toBe(true);
    expect(isValidExtensionEnd("2026-12-31", "2026-12-31")).toBe(false);
    expect(isValidExtensionEnd("2026-12-31", "2026-11-30")).toBe(false);
    expect(isValidExtensionEnd(null, "2026-11-30")).toBe(true);
  });
});

describe("finalização", () => {
  test("concluir só a partir do dia do término", () => {
    expect(canComplete("2026-12-31", day("2026-12-30"))).toBe(false);
    expect(canComplete("2026-12-31", day("2026-12-31"))).toBe(true);
    expect(canComplete(null, day("2027-01-01"))).toBe(false);
  });

  test("encerrar antecipadamente só antes do dia do término", () => {
    expect(canTerminateEarly("2026-12-31", day("2026-12-30"))).toBe(true);
    expect(canTerminateEarly("2026-12-31", day("2026-12-31"))).toBe(false);
    expect(canTerminateEarly(null, day("2026-01-01"))).toBe(false);
  });
});

describe("Art. 5º: relatórios parciais", () => {
  test("conta ciclos completos de 6 meses", () => {
    expect(countCompletedCycles("2026-01-10", "2026-07-09")).toBe(0);
    expect(countCompletedCycles("2026-01-10", "2026-07-10")).toBe(1);
    expect(countCompletedCycles("2026-01-10", "2027-01-10")).toBe(2);
  });

  test("a soma de meses respeita o último dia do mês (31/08 + 6 = 28/02)", () => {
    expect(countCompletedCycles("2026-08-31", "2027-02-27")).toBe(0);
    expect(countCompletedCycles("2026-08-31", "2027-02-28")).toBe(1);
  });

  test("estágio encerrado conta até a data do encerramento", () => {
    const terminated = internship({
      status: "TERMINATED",
      end: "2027-01-10",
      finalizedAt: "2026-08-01",
    });
    expect(getRequiredPartialReports(terminated)).toBe(1);
    expect(getRequiredPartialReports(internship({ end: "2027-01-10" }))).toBe(2);
    expect(getRequiredPartialReports(internship({ start: null }))).toBe(0);
  });

  test("o relatório parcial só é liberado após completar o ciclo", () => {
    expect(canSubmitPartialReport(internship(), day("2026-07-09"))).toBe(false);
    expect(canSubmitPartialReport(internship(), day("2026-07-10"))).toBe(true);
  });

  test("relatório pendente ou aprovado consome o ciclo; recusado não", () => {
    const now = day("2026-08-01");
    const withPending = internship({
      documents: [{ kind: "PARTIAL_REPORT", status: "PENDING" }],
    });
    const withRejected = internship({
      documents: [{ kind: "PARTIAL_REPORT", status: "REJECTED" }],
    });
    expect(canSubmitPartialReport(withPending, now)).toBe(false);
    expect(canSubmitPartialReport(withRejected, now)).toBe(true);
  });

  test("estágio recusado ou sem início não aceita relatório parcial", () => {
    const now = day("2026-08-01");
    expect(canSubmitPartialReport(internship({ status: "REJECTED" }), now)).toBe(false);
    expect(canSubmitPartialReport(internship({ start: null }), now)).toBe(false);
  });

  test("próxima data do relatório parcial", () => {
    expect(getNextPartialReportDate(internship())).toEqual(utc("2026-07-10"));
    expect(
      getNextPartialReportDate(
        internship({ documents: [{ kind: "PARTIAL_REPORT", status: "APPROVED" }] }),
      ),
    ).toBeNull(); // 10/01/2027 já passa do término (31/12/2026)
    expect(getNextPartialReportDate(internship({ start: null }))).toBeNull();
  });
});

describe("elegibilidade de documentos", () => {
  test("relatório parcial antes do início explica o motivo", () => {
    expect(
      getDocumentIneligibilityReason(
        internship({ start: null }),
        "PARTIAL_REPORT",
        day("2026-08-01"),
      ),
    ).toContain("após o início do estágio");
  });

  test("relatório parcial antes do ciclo informa a próxima data", () => {
    expect(
      getDocumentIneligibilityReason(internship(), "PARTIAL_REPORT", day("2026-03-01")),
    ).toContain("10/07/2026");
  });

  test("termo de realização e relatório final só após finalizar", () => {
    const active = internship();
    expect(getDocumentIneligibilityReason(active, "FINAL_REPORT")).toContain(
      "após o término ou encerramento",
    );
    const completed = internship({ status: "COMPLETED" });
    expect(getDocumentIneligibilityReason(completed, "FINAL_REPORT")).toBeNull();
    expect(getDocumentIneligibilityReason(completed, "COMPLETION_TERM")).toBeNull();
  });

  test("termo de rescisão só em encerramento antecipado", () => {
    expect(
      getDocumentIneligibilityReason(internship({ status: "COMPLETED" }), "TERMINATION_TERM"),
    ).toContain("encerramento antecipado");
    expect(
      getDocumentIneligibilityReason(internship({ status: "TERMINATED" }), "TERMINATION_TERM"),
    ).toBeNull();
  });

  test("documento já enviado não pode ser reenviado, salvo se recusado", () => {
    const sent = internship({
      status: "COMPLETED",
      documents: [{ kind: "FINAL_REPORT", status: "PENDING" }],
    });
    expect(getDocumentIneligibilityReason(sent, "FINAL_REPORT")).toContain(
      "já foi enviado",
    );
    const rejected = internship({
      status: "COMPLETED",
      documents: [{ kind: "FINAL_REPORT", status: "REJECTED" }],
    });
    expect(getDocumentIneligibilityReason(rejected, "FINAL_REPORT")).toBeNull();
  });

  test("lista os tipos que podem ser enviados agora", () => {
    expect(getEligibleDocumentKinds(internship(), day("2026-03-01"))).toEqual([]);
    expect(getEligibleDocumentKinds(internship(), day("2026-08-01"))).toEqual([
      "PARTIAL_REPORT",
    ]);
    expect(
      getEligibleDocumentKinds(
        internship({ status: "TERMINATED", finalizedAt: "2026-03-01" }),
        day("2026-03-02"),
      ),
    ).toEqual(["COMPLETION_TERM", "FINAL_REPORT", "TERMINATION_TERM"]);
  });
});

describe("Art. 5º II: checklist do certificado", () => {
  const completedOneYear = internship({
    status: "COMPLETED",
    start: "2026-01-10",
    end: "2027-01-10",
  });

  test("exige os relatórios parciais, o termo de realização e o relatório final", () => {
    expect(getCertificateChecklist(completedOneYear)).toEqual([
      { kind: "PARTIAL_REPORT", required: 2, approved: 0 },
      { kind: "COMPLETION_TERM", required: 1, approved: 0 },
      { kind: "FINAL_REPORT", required: 1, approved: 0 },
    ]);
  });

  test("estágio curto não exige relatório parcial", () => {
    const short = internship({ status: "COMPLETED", end: "2026-05-01" });
    expect(getCertificateChecklist(short).map((item) => item.kind)).toEqual([
      "COMPLETION_TERM",
      "FINAL_REPORT",
    ]);
  });

  test("encerramento antecipado exige o termo de rescisão", () => {
    const terminated = internship({
      status: "TERMINATED",
      finalizedAt: "2026-05-01",
    });
    expect(getCertificateChecklist(terminated).map((item) => item.kind)).toContain(
      "TERMINATION_TERM",
    );
  });

  test("só fica pronto com tudo aprovado e o estágio finalizado", () => {
    const approved = (kind: InternshipRuleInput["documents"][number]["kind"]) => ({
      kind,
      status: "APPROVED" as const,
    });
    const allApproved = {
      ...completedOneYear,
      documents: [
        approved("PARTIAL_REPORT"),
        approved("PARTIAL_REPORT"),
        approved("COMPLETION_TERM"),
        approved("FINAL_REPORT"),
      ],
    };
    expect(isCertificateReady(allApproved)).toBe(true);
    expect(
      isCertificateReady({ ...allApproved, documents: allApproved.documents.slice(1) }),
    ).toBe(false);
    expect(isCertificateReady({ ...allApproved, status: "ACTIVE" })).toBe(false);
  });
});
