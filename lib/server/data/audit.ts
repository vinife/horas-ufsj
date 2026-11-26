import "server-only";

import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuditFilters, AuditListInput, EntityHistoryInput } from "@/lib/schemas/audit.schema";

/** Registro da auditoria como chega ao navegador (somente leitura). */
export type AuditEntry = {
  id: string;
  seq: string;
  occurredAt: string;
  actorType: "user" | "system" | "worker";
  actorId: string | null;
  actorLabel: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  changes: Record<string, { before: unknown; after: unknown }> | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  outcome: "success" | "denied" | "error";
  hash: string;
};

export type AuditPage = { items: AuditEntry[]; nextCursor: string | null };

const TIME_ZONE_OFFSET = "-03:00"; // America/Sao_Paulo (sem horário de verão desde 2019)

function dayStart(day: string) {
  return new Date(`${day}T00:00:00.000${TIME_ZONE_OFFSET}`);
}

function nextDayStart(day: string) {
  const start = dayStart(day);
  return new Date(start.getTime() + 86_400_000);
}

export function auditWhere(filters: AuditFilters): Prisma.AuditLogWhereInput {
  return {
    ...(filters.from || filters.to
      ? {
          occurredAt: {
            ...(filters.from ? { gte: dayStart(filters.from) } : {}),
            ...(filters.to ? { lt: nextDayStart(filters.to) } : {}),
          },
        }
      : {}),
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.action ? { action: { startsWith: filters.action } } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
    ...(filters.outcome ? { outcome: filters.outcome } : {}),
  };
}

type AuditRow = Prisma.AuditLogGetPayload<object>;

export function toAuditEntry(row: AuditRow): AuditEntry {
  return {
    id: row.id,
    seq: row.seq.toString(),
    occurredAt: row.occurredAt.toISOString(),
    actorType: row.actorType,
    actorId: row.actorId,
    actorLabel: row.actorLabel,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    changes: (row.changes as AuditEntry["changes"]) ?? null,
    metadata: (row.metadata as AuditEntry["metadata"]) ?? null,
    ip: row.ip,
    userAgent: row.userAgent,
    requestId: row.requestId,
    outcome: row.outcome,
    hash: row.hash,
  };
}

/** Mais recentes primeiro, paginado por cursor (`seq`). */
export async function listAuditEvents(input: AuditListInput): Promise<AuditPage> {
  const rows = await db.auditLog.findMany({
    where: {
      ...auditWhere(input),
      ...(input.cursor ? { seq: { lt: BigInt(input.cursor) } } : {}),
    },
    orderBy: { seq: "desc" },
    take: input.limit + 1,
  });
  const page = rows.slice(0, input.limit);
  return {
    items: page.map(toAuditEntry),
    nextCursor: rows.length > input.limit ? page[page.length - 1].seq.toString() : null,
  };
}

/** Histórico de um registro (usuário, certificado, projeto, estágio…). */
export async function listEntityHistory(input: EntityHistoryInput, limit = 50): Promise<AuditEntry[]> {
  const rows = await db.auditLog.findMany({
    where: { entityType: input.entityType, entityId: input.entityId },
    orderBy: { seq: "desc" },
    take: limit,
  });
  return rows.map(toAuditEntry);
}

export type AuditFacets = {
  actions: string[];
  actors: { id: string; label: string }[];
  entityTypes: string[];
};

/** Opções dos filtros (ações, pessoas e tipos de registro que já aparecem). */
export async function getAuditFacets(): Promise<AuditFacets> {
  const [actions, actors, entityTypes] = await Promise.all([
    db.auditLog.findMany({ distinct: ["action"], select: { action: true }, orderBy: { action: "asc" }, take: 300 }),
    db.auditLog.findMany({
      where: { actorId: { not: null }, actorType: "user" },
      distinct: ["actorId"],
      select: { actorId: true, actorLabel: true },
      orderBy: { actorId: "asc" },
      take: 500,
    }),
    db.auditLog.findMany({
      where: { entityType: { not: null } },
      distinct: ["entityType"],
      select: { entityType: true },
      orderBy: { entityType: "asc" },
    }),
  ]);
  return {
    actions: actions.map((row) => row.action),
    actors: actors
      .map((row) => ({ id: row.actorId as string, label: row.actorLabel }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    entityTypes: entityTypes.map((row) => row.entityType as string),
  };
}

/** Lotes para a exportação em CSV (mesmos filtros da tela). */
export async function* iterateAuditEvents(filters: AuditFilters, batchSize = 1000): AsyncGenerator<AuditEntry> {
  let cursor: bigint | null = null;
  for (;;) {
    const rows: AuditRow[] = await db.auditLog.findMany({
      where: { ...auditWhere(filters), ...(cursor !== null ? { seq: { lt: cursor } } : {}) },
      orderBy: { seq: "desc" },
      take: batchSize,
    });
    if (rows.length === 0) return;
    for (const row of rows) yield toAuditEntry(row);
    cursor = rows[rows.length - 1].seq;
    if (rows.length < batchSize) return;
  }
}
