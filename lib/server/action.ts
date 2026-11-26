import "server-only";

import type { ActionResult } from "@/lib/action-result";
import { auditStandalone } from "@/lib/audit/audit";
import {
  contextFromHeaders,
  currentRequestHeaders,
  getRequestContext,
  runWithRequestContext,
} from "@/lib/audit/context";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { DomainError } from "./errors";
import { createLogger } from "@/lib/logger";

const INTERNAL_ERROR = "Erro interno do servidor.";

type Body<T> = () => Promise<T>;

function splitArgs<T>(nameOrFn: string | Body<T>, maybeFn?: Body<T>): [string | null, Body<T>] {
  return typeof nameOrFn === "string" ? [nameOrFn, maybeFn as Body<T>] : [null, nameOrFn];
}

/** Abre o contexto da requisição (requestId, IP, actor) para auditoria e logs. */
async function withContext<T>(operation: string | null, fn: Body<T>): Promise<T> {
  const current = getRequestContext();
  if (current) {
    current.operation ??= operation;
    return fn();
  }
  const context = contextFromHeaders(await currentRequestHeaders(), operation);
  return runWithRequestContext(context, fn);
}

/** Acesso recusado pelos guards (401/403): registrado na auditoria como `denied`. */
async function auditDenied(error: DomainError) {
  if (error.status !== 401 && error.status !== 403) return;
  await auditStandalone({
    action: "access.denied",
    outcome: "denied",
    metadata: { operation: getRequestContext()?.operation ?? null, status: error.status },
  });
}

const log = createLogger("Server");

function logUnexpected(kind: string, error: unknown) {
  log.error(`[${kind}] Erro inesperado`, {
    operation: getRequestContext()?.operation ?? null,
    error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : String(error),
  });
}

/**
 * Executa o corpo de uma Server Action convertendo `DomainError` em
 * `ActionFailure`. Erros de controle do Next (`redirect`, `notFound`) são
 * relançados; erros inesperados são logados e mascarados. Acessos recusados
 * (401/403) viram eventos `denied` na auditoria.
 *
 *   runAction("nomeDaAction", async () => { guard → parse → service })
 */
export async function runAction<T>(fn: Body<T>): Promise<ActionResult<T>>;
export async function runAction<T>(name: string, fn: Body<T>): Promise<ActionResult<T>>;
export async function runAction<T>(nameOrFn: string | Body<T>, maybeFn?: Body<T>): Promise<ActionResult<T>> {
  const [name, fn] = splitArgs(nameOrFn, maybeFn);
  return withContext(name, async () => {
    try {
      return { ok: true, data: await fn() } as const;
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof DomainError) {
        await auditDenied(error);
        return {
          ok: false,
          error: error.message,
          status: error.status,
          ...(error.issues ? { issues: error.issues } : {}),
        };
      }
      logUnexpected("Server Action", error);
      return { ok: false, error: INTERNAL_ERROR, status: 500 };
    }
  });
}

function withRequestId(response: Response) {
  const requestId = getRequestContext()?.requestId;
  if (requestId) {
    try {
      response.headers.set("x-request-id", requestId);
    } catch {
      // headers imutáveis (ex.: Response.redirect): segue sem o id
    }
  }
  return response;
}

/**
 * Equivalente de `runAction` para os Route Handlers restantes: devolve a
 * resposta produzida por `fn` ou converte `DomainError` em JSON com o status
 * correspondente. Também devolve o header `x-request-id`.
 */
export async function runRoute(fn: Body<Response>): Promise<Response>;
export async function runRoute(name: string, fn: Body<Response>): Promise<Response>;
export async function runRoute(nameOrFn: string | Body<Response>, maybeFn?: Body<Response>): Promise<Response> {
  const [name, fn] = splitArgs(nameOrFn, maybeFn);
  return withContext(name, async () => {
    try {
      return withRequestId(await fn());
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof DomainError) {
        await auditDenied(error);
        return withRequestId(
          NextResponse.json(
            {
              error: error.message,
              ...(error.issues ? { issues: error.issues } : {}),
            },
            { status: error.status },
          ),
        );
      }
      logUnexpected("Route Handler", error);
      return withRequestId(NextResponse.json({ error: INTERNAL_ERROR }, { status: 500 }));
    }
  });
}
