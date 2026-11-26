import { describe, expect, test } from "bun:test";
import {
  emailSchema,
  idSchema,
  pageNumberSchema,
  pageSizeSchema,
  safeSearchQuerySchema,
} from "./common.schema";

describe("schemas comuns", () => {
  test("paginação converte texto e aplica padrões", () => {
    expect(pageNumberSchema.parse(undefined)).toBe(1);
    expect(pageNumberSchema.parse("")).toBe(1);
    expect(pageNumberSchema.parse("3")).toBe(3);
    expect(pageSizeSchema.parse(undefined)).toBe(10);
    expect(pageSizeSchema.parse("100")).toBe(100);
  });

  test("paginação recusa valores fora do intervalo", () => {
    expect(pageNumberSchema.safeParse("0").success).toBe(false);
    expect(pageSizeSchema.safeParse("101").success).toBe(false);
    expect(pageNumberSchema.safeParse("1.5").success).toBe(false);
  });

  test("busca limitada a 100 caracteres, vazia por padrão", () => {
    expect(safeSearchQuerySchema.parse(undefined)).toBe("");
    expect(safeSearchQuerySchema.parse("  termo ")).toBe("termo");
    expect(safeSearchQuerySchema.safeParse("x".repeat(101)).success).toBe(false);
  });

  test("id e e-mail", () => {
    expect(idSchema.safeParse("  ").success).toBe(false);
    expect(idSchema.parse(" abc ")).toBe("abc");
    expect(emailSchema.safeParse("a@b.com").success).toBe(true);
    expect(emailSchema.safeParse("a@").success).toBe(false);
  });
});
