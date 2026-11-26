import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Healthcheck de `/api/health` (lógica pura, testável sem banco/Redis).
 *
 * - Cada dependência tem timeout próprio; falha ou timeout = "fail".
 * - O resultado fica em cache por `cacheMs`: dentro da janela todas as
 *   requisições recebem a mesma promise (sem checagens em paralelo).
 * - A resposta nunca traz versões nem mensagens de erro.
 */

export type HealthCheckStatus = "ok" | "fail";
export type HealthResult = {
  status: HealthCheckStatus;
  checks: Record<string, HealthCheckStatus>;
};
export type HealthChecks = Record<string, () => Promise<unknown>>;

export const HEALTH_CHECK_TIMEOUT_MS = 2_000;
export const HEALTH_CACHE_MS = 5_000;

function withTimeout(run: () => Promise<unknown>, timeoutMs: number) {
  return new Promise<HealthCheckStatus>((resolve) => {
    const timer = setTimeout(() => resolve("fail"), timeoutMs);
    Promise.resolve()
      .then(run)
      .then(
        () => resolve("ok"),
        () => resolve("fail"),
      )
      .finally(() => clearTimeout(timer));
  });
}

export async function runHealthChecks(
  checks: HealthChecks,
  timeoutMs = HEALTH_CHECK_TIMEOUT_MS,
): Promise<HealthResult> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, run]) => [name, await withTimeout(run, timeoutMs)] as const),
  );
  const result = Object.fromEntries(entries);
  return {
    status: entries.every(([, status]) => status === "ok") ? "ok" : "fail",
    checks: result,
  };
}

export function createCachedHealthCheck(
  checks: HealthChecks,
  { cacheMs = HEALTH_CACHE_MS, timeoutMs = HEALTH_CHECK_TIMEOUT_MS, now = Date.now } = {},
) {
  let cached: { at: number; promise: Promise<HealthResult> } | null = null;
  return function check(): Promise<HealthResult> {
    const current = now();
    if (cached && current - cached.at < cacheMs) return cached.promise;
    const promise = runHealthChecks(checks, timeoutMs);
    cached = { at: current, promise };
    return promise;
  };
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

/**
 * Acesso externo opcional: o Caddy só deixa passar `/api/health` de fora
 * quando há o header `X-Health-Token`; aqui ele precisa bater com
 * `HEALTH_TOKEN` (comparação em tempo constante sobre os hashes, para não
 * vazar o tamanho). Sem header = requisição interna (rede do Docker).
 */
export function isHealthRequestAllowed(provided: string | null, expected: string | undefined) {
  if (provided === null) return true;
  if (!expected) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}
