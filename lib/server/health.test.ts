import { describe, expect, test } from "bun:test";
import { createCachedHealthCheck, isHealthRequestAllowed, runHealthChecks } from "./health";

describe("runHealthChecks", () => {
  test("ok quando todas as dependências respondem", async () => {
    const result = await runHealthChecks({ database: async () => 1, redis: async () => "PONG" });
    expect(result).toEqual({ status: "ok", checks: { database: "ok", redis: "ok" } });
  });

  test("fail sem expor a mensagem de erro", async () => {
    const result = await runHealthChecks({
      database: async () => {
        throw new Error("senha incorreta para ufsj_user");
      },
      redis: async () => "PONG",
    });
    expect(result).toEqual({ status: "fail", checks: { database: "fail", redis: "ok" } });
    expect(JSON.stringify(result)).not.toContain("senha");
  });

  test("timeout conta como falha", async () => {
    const result = await runHealthChecks({ redis: () => new Promise(() => {}) }, 20);
    expect(result.checks.redis).toBe("fail");
  });
});

describe("createCachedHealthCheck", () => {
  test("reaproveita o resultado dentro da janela e refaz depois", async () => {
    let calls = 0;
    let clock = 0;
    const check = createCachedHealthCheck({ database: async () => calls++ }, { cacheMs: 5_000, now: () => clock });
    await Promise.all([check(), check(), check()]);
    expect(calls).toBe(1);
    clock = 4_999;
    await check();
    expect(calls).toBe(1);
    clock = 5_000;
    await check();
    expect(calls).toBe(2);
  });
});

describe("isHealthRequestAllowed", () => {
  test("sem header: requisição interna", () => {
    expect(isHealthRequestAllowed(null, undefined)).toBe(true);
    expect(isHealthRequestAllowed(null, "segredo")).toBe(true);
  });
  test("com header exige HEALTH_TOKEN definido e igual", () => {
    expect(isHealthRequestAllowed("qualquer", undefined)).toBe(false);
    expect(isHealthRequestAllowed("", "")).toBe(false);
    expect(isHealthRequestAllowed("errado", "segredo")).toBe(false);
    expect(isHealthRequestAllowed("segredo-mais-longo", "segredo")).toBe(false);
    expect(isHealthRequestAllowed("segredo", "segredo")).toBe(true);
  });
});
