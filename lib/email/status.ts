import { getRedis } from "@/lib/redis";

/**
 * Estado das caixas do mail-worker no Redis, lido em Configurações → Status
 * (o heartbeat fica em lib/monitoring/heartbeat.ts):
 *   mail:inbox-status:<caixa>     → última leitura, último sucesso e último erro
 * Falhas aqui nunca afetam o envio/leitura.
 */

const INBOX_STATUS_PREFIX = "mail:inbox-status:";

export type InboxRunStatus = {
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  lastSummary: string | null;
};

function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

export async function recordInboxRun(
  mailboxId: string,
  result: { summary: Record<string, number> } | { error: unknown },
) {
  try {
    const redis = await getRedis();
    const now = new Date().toISOString();
    const fields: Record<string, string> =
      "error" in result
        ? { lastRunAt: now, lastError: errorMessage(result.error), lastErrorAt: now }
        : { lastRunAt: now, lastSuccessAt: now, lastSummary: JSON.stringify(result.summary) };
    await redis.hSet(`${INBOX_STATUS_PREFIX}${mailboxId}`, fields);
  } catch {
    // ignora
  }
}

export async function readInboxRun(mailboxId: string): Promise<InboxRunStatus> {
  const empty: InboxRunStatus = {
    lastRunAt: null,
    lastSuccessAt: null,
    lastError: null,
    lastErrorAt: null,
    lastSummary: null,
  };
  try {
    const redis = await getRedis();
    const data = await redis.hGetAll(`${INBOX_STATUS_PREFIX}${mailboxId}`);
    return { ...empty, ...data };
  } catch {
    return empty;
  }
}
