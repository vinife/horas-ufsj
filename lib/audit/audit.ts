import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getProcessActor, getRequestContext, type AuditActor } from "./context";
import type { AuditChanges } from "./diff";
import { redactDeep } from "./redact";
import { createLogger } from "@/lib/logger";

const log = createLogger("Audit");

/**
 * Trilha de auditoria (README → "Auditoria").
 *
 * REGRA: toda mutação de negócio chama `audit(tx, evento)` com o MESMO `tx`
 * da alteração (`db.$transaction(async (tx) => …)`): se a alteração falhar,
 * o registro não existe; se o registro falhar, a alteração é desfeita.
 *
 * `auditStandalone` é só para eventos sem alteração de dados (login, acesso
 * negado, exportação, verificação): grava fora de transação e nunca lança.
 *
 * Ações: `dominio.entidade.verbo` em inglês, minúsculas
 * (ex.: "certificate.review", "user.permission.update", "auth.login.failure").
 * seq/prevHash/hash/occurredAt são preenchidos pelo banco (trigger).
 */

export type AuditOutcome = "success" | "denied" | "error";

export type AuditEvent = {
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  changes?: AuditChanges | null;
  metadata?: Record<string, unknown> | null;
  outcome?: AuditOutcome;
  /** Padrão: o usuário da requisição atual, ou o actor do processo. */
  actor?: AuditActor;
};

type AuditWriter = { auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> } };

const ACTION = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function buildAuditRow(event: AuditEvent): Prisma.AuditLogUncheckedCreateInput {
  if (!ACTION.test(event.action)) throw new Error(`Ação de auditoria fora do padrão: ${event.action}`);
  const context = getRequestContext();
  const actor = event.actor ?? context?.actor ?? getProcessActor();
  const metadata = event.metadata ? redactDeep(event.metadata) : null;
  return {
    actorType: actor.type,
    actorId: actor.id ?? null,
    actorLabel: actor.label.slice(0, 200),
    action: event.action,
    entityType: event.entityType ?? null,
    entityId: event.entityId ?? null,
    changes: (event.changes ?? undefined) as Prisma.InputJsonValue | undefined,
    metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    ip: context?.ip ?? null,
    userAgent: context?.userAgent ?? null,
    requestId: context?.requestId ?? null,
    outcome: event.outcome ?? "success",
  };
}

/** Grava o evento na transação `tx` (a mesma da alteração). */
export async function audit(tx: AuditWriter, event: AuditEvent) {
  await tx.auditLog.create({ data: buildAuditRow(event) });
}

/**
 * Variante para `db.$transaction([...])` em lista: devolve a operação do
 * Prisma para entrar na MESMA lista (atômica junto com as demais).
 */
export function auditOperation(client: Pick<typeof db, "auditLog">, event: AuditEvent) {
  return client.auditLog.create({ data: buildAuditRow(event) });
}

/** Evento sem alteração de dados (login, acesso negado…). Nunca lança. */
export async function auditStandalone(event: AuditEvent) {
  try {
    await db.auditLog.create({ data: buildAuditRow(event) });
  } catch (error) {
    log.error("Falha ao gravar evento de auditoria", {
      action: event.action,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
