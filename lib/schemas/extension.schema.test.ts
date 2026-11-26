import { describe, expect, test } from "bun:test";
import {
  extensionProjectFormSchema,
  reviewExtensionCertificateSchema,
  reviewExtensionProjectSchema,
} from "./extension.schema";

const validProject = {
  title: "Projeto",
  coordinatorName: "Coordenadora",
  coordinatorEmail: "coord@ufsj.edu.br",
  coordinatorInstitution: "UFSJ",
  workPlan: "Plano de trabalho",
};

describe("extensionProjectFormSchema", () => {
  test("aceita um projeto completo e remove espaços", () => {
    expect(
      extensionProjectFormSchema.parse({ ...validProject, title: "  Projeto  " }).title,
    ).toBe("Projeto");
  });

  test("todos os campos são obrigatórios", () => {
    for (const key of Object.keys(validProject)) {
      expect(
        extensionProjectFormSchema.safeParse({ ...validProject, [key]: "  " }).success,
      ).toBe(false);
    }
  });

  test("e-mail do coordenador precisa ser válido", () => {
    expect(
      extensionProjectFormSchema.safeParse({
        ...validProject,
        coordinatorEmail: "nao-e-email",
      }).success,
    ).toBe(false);
  });
});

describe("avaliação de extensão", () => {
  test("recusar o projeto exige motivo", () => {
    expect(reviewExtensionProjectSchema.safeParse({ decision: "deny" }).success).toBe(false);
    expect(
      reviewExtensionProjectSchema.safeParse({ decision: "deny", commentary: "Falta plano" })
        .success,
    ).toBe(true);
    expect(reviewExtensionProjectSchema.safeParse({ decision: "allow" }).success).toBe(true);
  });

  test("certificado: horas entre 0 e 200 e motivo na recusa", () => {
    expect(
      reviewExtensionCertificateSchema.safeParse({ decision: "allow", hours: "200" }).success,
    ).toBe(true);
    expect(
      reviewExtensionCertificateSchema.safeParse({ decision: "allow", hours: 201 }).success,
    ).toBe(false);
    expect(
      reviewExtensionCertificateSchema.safeParse({ decision: "deny", hours: 0 }).success,
    ).toBe(false);
  });
});
