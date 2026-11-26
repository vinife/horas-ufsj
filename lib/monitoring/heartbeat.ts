import { writeFile } from "node:fs/promises";
import { getRedis } from "@/lib/redis";

/**
 * Heartbeat dos processos sem HTTP (mail-worker, backup; o worker-ia faz o
 * mesmo em Python):
 *   - Redis `<serviço>:heartbeat` = {at, ...detalhes}, expira em 30 s → aba
 *     Configurações → Status;
 *   - arquivo `/tmp/alive` tocado a cada batida → healthcheck do Docker
 *     (`find /tmp/alive -mmin -1`), que não depende do Redis.
 * Falhas aqui nunca derrubam o processo.
 */

export const HEARTBEAT_TTL_SECONDS = 30;
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const ALIVE_FILE = process.env.ALIVE_FILE ?? "/tmp/alive";

export const HEARTBEAT_SERVICES = ["mail-worker", "worker-ia", "backup"] as const;
export type HeartbeatService = (typeof HEARTBEAT_SERVICES)[number];

export type Heartbeat = { at: string; [key: string]: unknown };

export function heartbeatKey(service: HeartbeatService) {
  return `${service}:heartbeat`;
}

export async function writeHeartbeat(service: HeartbeatService, details: Record<string, unknown> = {}) {
  const at = new Date().toISOString();
  await Promise.allSettled([
    writeFile(ALIVE_FILE, at),
    (async () => {
      const redis = await getRedis();
      await redis.set(heartbeatKey(service), JSON.stringify({ at, ...details }), { EX: HEARTBEAT_TTL_SECONDS });
    })(),
  ]);
}

export async function readHeartbeat(service: HeartbeatService): Promise<Heartbeat | null> {
  try {
    const redis = await getRedis();
    const raw = await redis.get(heartbeatKey(service));
    return raw ? (JSON.parse(raw) as Heartbeat) : null;
  } catch {
    return null;
  }
}

/** Bate agora e a cada `HEARTBEAT_INTERVAL_MS`; devolve a função que para. */
export function startHeartbeat(service: HeartbeatService, details: () => Record<string, unknown> = () => ({})) {
  void writeHeartbeat(service, details());
  const timer = setInterval(() => void writeHeartbeat(service, details()), HEARTBEAT_INTERVAL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
