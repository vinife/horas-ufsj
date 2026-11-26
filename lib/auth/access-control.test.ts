import { describe, expect, test } from "bun:test";
import {
  getUserTypeFromEmail,
  isInstitutionalEmail,
  normalizeEmail,
} from "./access-control";

describe("controle de acesso por domínio de e-mail", () => {
  test("normaliza espaços e maiúsculas", () => {
    expect(normalizeEmail("  Fulano@UFSJ.edu.br ")).toBe("fulano@ufsj.edu.br");
  });

  test("professor (ufsj.edu.br) vira ADMIN e aluno (aluno.ufsj.edu.br) vira STUDENT", () => {
    expect(getUserTypeFromEmail("prof@ufsj.edu.br")).toBe("ADMIN");
    expect(getUserTypeFromEmail("ALUNO@Aluno.UFSJ.edu.br")).toBe("STUDENT");
  });

  test("domínios de fora da UFSJ não recebem perfil", () => {
    expect(getUserTypeFromEmail("alguem@gmail.com")).toBeNull();
    expect(getUserTypeFromEmail("alguem@falso-ufsj.edu.br")).toBeNull();
    expect(getUserTypeFromEmail("sem-arroba")).toBeNull();
    expect(isInstitutionalEmail("alguem@gmail.com")).toBe(false);
    expect(isInstitutionalEmail("sem-arroba")).toBe(false);
    expect(isInstitutionalEmail("prof@ufsj.edu.br")).toBe(true);
  });
});
