import { db } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { createCachedHealthCheck, isHealthRequestAllowed } from "@/lib/server/health";

/**
 * Healthcheck usado pelo Docker (`web`) e, opcionalmente, por um monitor
 * externo com `X-Health-Token`. O Caddy bloqueia o acesso externo sem token.
 * Responde só "ok"/"fail" por dependência — sem versões nem erros.
 */
export const dynamic = "force-dynamic";

const check = createCachedHealthCheck({
  database: () => db.$queryRaw`SELECT 1`,
  redis: async () => (await getRedis()).ping(),
});

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!isHealthRequestAllowed(request.headers.get("x-health-token"), process.env.HEALTH_TOKEN)) {
    return new Response("Not Found", { status: 404, headers: NO_STORE });
  }
  const result = await check();
  return Response.json(result, { status: result.status === "ok" ? 200 : 503, headers: NO_STORE });
}
