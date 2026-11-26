import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

/**
 * Contexto da requisição para a auditoria e os logs (AsyncLocalStorage).
 * Aberto por `runAction`/`runRoute` (lib/server/action.ts) a partir dos
 * headers; o actor é preenchido pelos guards (`requireSession`).
 * Fora de uma requisição (workers), vale o actor do processo.
 */

export type AuditActorType = "user" | "system" | "worker";
export type AuditActor = { type: AuditActorType; id?: string | null; label: string };

export type RequestContext = {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
  actor: AuditActor | null;
  /** Nome da Server Action / rota (para eventos `denied` e logs). */
  operation: string | null;
};

const storage = new AsyncLocalStorage<RequestContext>();

let processActor: AuditActor = { type: "system", label: "sistema" };

/** Actor padrão dos eventos gravados fora de requisição (ex.: mail-worker). */
export function setProcessActor(actor: AuditActor) {
  processActor = actor;
}

export function getProcessActor() {
  return processActor;
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function runWithRequestContext<T>(context: RequestContext, fn: () => Promise<T>) {
  return storage.run(context, fn);
}

export function setContextActor(actor: AuditActor) {
  const context = storage.getStore();
  if (context) context.actor = actor;
}

const MAX_USER_AGENT = 300;
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,100}$/;

type HeaderReader = { get(name: string): string | null };

/** Monta o contexto a partir dos headers (o Caddy define X-Forwarded-For e X-Request-Id). */
export function contextFromHeaders(headers: HeaderReader | null | undefined, operation: string | null = null): RequestContext {
  const incomingId = headers?.get("x-request-id")?.trim();
  const forwardedFor = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwardedFor || headers?.get("x-real-ip")?.trim() || null;
  const userAgent = headers?.get("user-agent")?.slice(0, MAX_USER_AGENT) ?? null;
  return {
    requestId: incomingId && REQUEST_ID.test(incomingId) ? incomingId : randomUUID(),
    ip,
    userAgent,
    actor: null,
    operation,
  };
}

/** Headers da requisição atual (Server Action / Route Handler), ou null fora dela. */
export async function currentRequestHeaders(): Promise<HeaderReader | null> {
  try {
    const { headers } = await import("next/headers");
    if (typeof headers !== "function") return null;
    return await headers();
  } catch {
    return null;
  }
}
