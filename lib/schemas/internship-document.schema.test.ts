import { describe, expect, test } from "bun:test";
import {
  internshipDocumentUploadSchema,
  reviewInternshipDocumentSchema,
  setInternshipHoursSchema,
} from "./internship-document.schema";

const pdf = new File([new Uint8Array(10)], "relatorio.pdf", {
  type: "application/pdf",
});

describe("documentos de estágio", () => {
  test("tipo de documento precisa existir", () => {
    expect(
      internshipDocumentUploadSchema.safeParse({ kind: "FINAL_REPORT", file: pdf }).success,
    ).toBe(true);
    expect(
      internshipDocumentUploadSchema.safeParse({ kind: "OUTRO", file: pdf }).success,
    ).toBe(false);
  });

  test("recusar documento exige motivo", () => {
    expect(reviewInternshipDocumentSchema.safeParse({ decision: "deny" }).success).toBe(false);
    expect(reviewInternshipDocumentSchema.safeParse({ decision: "allow" }).success).toBe(true);
  });

  test("horas do estágio: inteiro não negativo", () => {
    expect(setInternshipHoursSchema.parse({ hours: "120" }).hours).toBe(120);
    expect(setInternshipHoursSchema.safeParse({ hours: -1 }).success).toBe(false);
    expect(setInternshipHoursSchema.safeParse({ hours: 1.5 }).success).toBe(false);
  });
});
