import { describe, expect, mock, test } from "bun:test";
import { z } from "zod";

mock.module("server-only", () => ({}));

const { DomainError } = await import("@/lib/server/errors");
const { formDataToObject, parseFormDataOrThrow, parseOrThrow } = await import(
  "./parse"
);

const schema = z.object({ name: z.string().min(1), hours: z.coerce.number() });

function thrown(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("esperava uma exceção");
}

describe("parseOrThrow", () => {
  test("retorna os dados validados", () => {
    expect(parseOrThrow(schema, { name: "a", hours: "3" })).toEqual({
      name: "a",
      hours: 3,
    });
  });

  test("lança DomainError 422 com as issues por campo", () => {
    const error = thrown(() => parseOrThrow(schema, { name: "" }, "Inválido."));
    expect(error).toBeInstanceOf(DomainError);
    const domainError = error as InstanceType<typeof DomainError>;
    expect(domainError.status).toBe(422);
    expect(domainError.message).toBe("Inválido.");
    expect(domainError.issues?.map((issue) => issue.path)).toContain("name");
  });
});

describe("FormData", () => {
  test("a última ocorrência de cada chave vence", () => {
    const formData = new FormData();
    formData.append("name", "primeiro");
    formData.append("name", "segundo");
    expect(formDataToObject(formData)).toEqual({ name: "segundo" });
  });

  test("valida o formulário e usa a mensagem de formulário", () => {
    const formData = new FormData();
    formData.append("name", "x");
    formData.append("hours", "10");
    expect(parseFormDataOrThrow(schema, formData)).toEqual({ name: "x", hours: 10 });

    const error = thrown(() => parseFormDataOrThrow(schema, new FormData()));
    expect((error as Error).message).toBe("Validação do formulário falhou.");
  });
});
