import { describe, expect, test } from "bun:test";
import {
  createUserSchema,
  updateUserStatusSchema,
  userListQuerySchema,
} from "./user.schema";

describe("schemas de usuários", () => {
  test("novo usuário é aluno por padrão", () => {
    expect(createUserSchema.parse({ email: "a@aluno.ufsj.edu.br" }).role).toBe("STUDENT");
  });

  test("e-mail inválido é recusado", () => {
    expect(createUserSchema.safeParse({ email: "x" }).success).toBe(false);
  });

  test("status e perfil precisam ser conhecidos", () => {
    expect(
      updateUserStatusSchema.safeParse({ userId: "u1", status: "APPROVED" }).success,
    ).toBe(true);
    expect(
      updateUserStatusSchema.safeParse({ userId: "u1", status: "BANIDO" }).success,
    ).toBe(false);
    expect(
      updateUserStatusSchema.safeParse({ userId: "u1", status: "APPROVED", role: "ROOT" })
        .success,
    ).toBe(false);
    expect(updateUserStatusSchema.safeParse({ userId: " ", status: "APPROVED" }).success).toBe(
      false,
    );
  });

  test("filtros da listagem", () => {
    expect(userListQuerySchema.parse({})).toEqual({
      q: "",
      page: 1,
      pageSize: 10,
      sortBy: "createdAt",
      sortDir: "desc",
    });
    expect(userListQuerySchema.safeParse({ sortBy: "senha" }).success).toBe(false);
    expect(userListQuerySchema.safeParse({ role: "OUTRO" }).success).toBe(false);
  });
});
