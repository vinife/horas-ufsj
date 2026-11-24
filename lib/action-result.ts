/**
 * Contrato de retorno das Server Actions. Este módulo é isomórfico (pode ser
 * importado tanto no servidor quanto no cliente).
 *
 * Erros esperados (validação, autorização, regras de negócio) voltam como
 * `{ ok: false }` em vez de exceções, porque o Next.js oculta a mensagem de
 * erros lançados através da fronteira servidor → cliente em produção.
 */
export type ActionIssue = { path: string; message: string };

export type ActionSuccess<T> = { ok: true; data: T };
export type ActionFailure = {
  ok: false;
  error: string;
  status: number;
  issues?: ActionIssue[];
};

export type ActionResult<T> = ActionSuccess<T> | ActionFailure;

export class ActionError extends Error {
  readonly status: number;
  readonly issues?: ActionIssue[];

  constructor(failure: ActionFailure) {
    super(failure.error);
    this.name = "ActionError";
    this.status = failure.status;
    this.issues = failure.issues;
  }
}

/**
 * Converte um `ActionResult` em valor ou exceção. Útil dentro de `queryFn` /
 * `mutationFn` do React Query, que esperam promessas rejeitadas em caso de
 * erro.
 */
export function unwrap<T>(result: ActionResult<T>): T {
  if (result.ok) return result.data;
  throw new ActionError(result);
}
