import type { ActionIssue } from "@/lib/action-result";

/**
 * Erro de domínio esperado (validação, autorização, regra de negócio).
 * Convertido em `ActionFailure` pelas Server Actions e em resposta JSON pelos
 * Route Handlers, preservando o status HTTP equivalente.
 */
export class DomainError extends Error {
  readonly status: number;
  readonly issues?: ActionIssue[];

  constructor(message: string, status = 400, issues?: ActionIssue[]) {
    super(message);
    this.name = "DomainError";
    this.status = status;
    this.issues = issues;
  }
}

export const unauthorized = (message = "Unauthorized") =>
  new DomainError(message, 401);
export const forbidden = (message = "Forbidden") =>
  new DomainError(message, 403);
export const notFound = (message: string) => new DomainError(message, 404);
export const conflict = (message: string) => new DomainError(message, 409);
export const unprocessable = (message: string, issues?: ActionIssue[]) =>
  new DomainError(message, 422, issues);
