import "server-only";

import type { ActionResult } from "@/lib/action-result";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { DomainError } from "./errors";

const INTERNAL_ERROR = "Erro interno do servidor.";

/**
 * Executa o corpo de uma Server Action convertendo `DomainError` em
 * `ActionFailure`. Erros de controle do Next (`redirect`, `notFound`) são
 * relançados; erros inesperados são logados e mascarados.
 */
export async function runAction<T>(
  fn: () => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof DomainError) {
      return {
        ok: false,
        error: error.message,
        status: error.status,
        ...(error.issues ? { issues: error.issues } : {}),
      };
    }
    console.error("[Server Action] Erro inesperado:", error);
    return { ok: false, error: INTERNAL_ERROR, status: 500 };
  }
}

/**
 * Equivalente de `runAction` para os Route Handlers restantes: devolve a
 * resposta produzida por `fn` ou converte `DomainError` em JSON com o status
 * correspondente.
 */
export async function runRoute(
  fn: () => Promise<Response>,
): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof DomainError) {
      return NextResponse.json(
        {
          error: error.message,
          ...(error.issues ? { issues: error.issues } : {}),
        },
        { status: error.status },
      );
    }
    console.error("[Route Handler] Erro inesperado:", error);
    return NextResponse.json({ error: INTERNAL_ERROR }, { status: 500 });
  }
}
