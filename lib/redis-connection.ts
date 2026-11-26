import type { ConnectionOptions } from "bullmq";

/**
 * Conexão Redis usada por todas as filas BullMQ (produtores no Next e o
 * mail-worker). Prefere REDIS_URL (o mesmo valor usado pelo worker-ia);
 * sem ela, cai em REDIS_HOST/REDIS_PORT.
 */
export function getRedisConnection(): ConnectionOptions {
  const url = process.env.REDIS_URL?.trim();
  if (url) {
    const parsed = new URL(url);
    const db = parsed.pathname.replace("/", "");
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      db: db ? Number(db) : undefined,
      tls: parsed.protocol === "rediss:" ? {} : undefined,
    };
  }

  return {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6379", 10),
  };
}

export const redisConnection = getRedisConnection();
