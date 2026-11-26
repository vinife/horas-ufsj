import { createClient, type RedisClientType } from "redis";
import { createLogger } from "@/lib/logger";

const log = createLogger("Redis");

type GlobalForRedis = {
  redis?: RedisClientType;
};

const globalForRedis = globalThis as unknown as GlobalForRedis;

export const redis =
  globalForRedis.redis ??
  createClient({
    url: process.env.REDIS_URL,
  });

redis.on("error", (err) => {
  log.error("Erro no cliente Redis", { error: err });
});

if (process.env.NODE_ENV !== "production") {
  globalForRedis.redis = redis;
}

export async function getRedis() {
  if (!redis.isOpen) {
    await redis.connect();
  }
  return redis;
}
