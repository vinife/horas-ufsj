import { unprocessable } from "@/lib/server/errors";
import type { z } from "zod";
import { formatZodError } from "./format-zod-error";

/** Valida `input` com `schema` ou lança `DomainError` 422 com as issues. */
export function parseOrThrow<T extends z.ZodTypeAny>(
  schema: T,
  input: unknown,
  message = "Validação de requisição falhou.",
): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw unprocessable(message, formatZodError(result.error));
}

/** Converte `FormData` em objeto simples (última ocorrência de cada chave). */
export function formDataToObject(formData: FormData) {
  const payload: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    payload[key] = value;
  }
  return payload;
}

export function parseFormDataOrThrow<T extends z.ZodTypeAny>(
  schema: T,
  formData: FormData,
): z.infer<T> {
  return parseOrThrow(
    schema,
    formDataToObject(formData),
    "Validação do formulário falhou.",
  );
}
