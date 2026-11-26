import { describe, expect, test } from "bun:test";
import {
  finalizeInternshipSchema,
  reviewInternshipSubmissionSchema,
} from "./internship.schema";

const signed = new File([new Uint8Array(10)], "termo.pdf", {
  type: "application/pdf",
});

const approval = {
  decision: "allow",
  file: signed,
  company: "Empresa",
  supervisor: "Supervisor",
  start: "2026-01-10",
  end: "2026-12-31",
};

describe("reviewInternshipSubmissionSchema", () => {
  test("aprovação com dados do estágio e termo assinado", () => {
    const result = reviewInternshipSubmissionSchema.parse(approval);
    expect(result.decision).toBe("allow");
    if (result.decision === "allow") {
      expect(result.start).toBeInstanceOf(Date);
    }
  });

  test("aprovação exige arquivo, empresa e supervisor", () => {
    for (const key of ["file", "company", "supervisor"]) {
      const input: Record<string, unknown> = { ...approval };
      delete input[key];
      expect(reviewInternshipSubmissionSchema.safeParse(input).success).toBe(false);
    }
  });

  test("o término deve ser posterior ao início", () => {
    const result = reviewInternshipSubmissionSchema.safeParse({
      ...approval,
      end: "2026-01-10",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["end"]);
  });

  test("recusa exige o motivo e dispensa os dados do estágio", () => {
    expect(
      reviewInternshipSubmissionSchema.safeParse({ decision: "deny", commentary: " " })
        .success,
    ).toBe(false);
    expect(
      reviewInternshipSubmissionSchema.safeParse({
        decision: "deny",
        commentary: "Falta assinatura",
      }).success,
    ).toBe(true);
  });
});

test("finalização aceita só concluir ou encerrar", () => {
  expect(finalizeInternshipSchema.safeParse({ status: "COMPLETED" }).success).toBe(true);
  expect(finalizeInternshipSchema.safeParse({ status: "TERMINATED" }).success).toBe(true);
  expect(finalizeInternshipSchema.safeParse({ status: "ACTIVE" }).success).toBe(false);
});
