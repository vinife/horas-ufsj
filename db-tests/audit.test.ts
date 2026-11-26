/**
 * Testes da auditoria contra um Postgres de verdade (bun run test:db).
 *
 *   TEST_DATABASE_URL=postgresql://<dono>:<senha>@localhost:5432/postgres bun run test:db
 *
 * Cria um banco descartável, aplica as migrations e o papel da aplicação,
 * roda os testes e apaga o banco no fim. Sem TEST_DATABASE_URL (ou fora do
 * `test:db`), tudo é pulado — `bun test` usa um banco falso e não deve
 * misturar com estes.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Client, Pool } from "pg";
import { audit } from "@/lib/audit/audit";
import { prismaChainReader, verifyChain } from "@/lib/audit/verify";
import { provisionAppRole } from "@/lib/backup/app-role";
import { withDatabase } from "@/lib/backup/database-url";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const enabled = Boolean(ADMIN_URL) && process.env.HORAS_DB_TESTS === "1";
const suffix = randomBytes(4).toString("hex");
const DB_NAME = `horas_test_${suffix}`;
const APP_ROLE = `horas_app_test_${suffix}`;
const APP_PASSWORD = randomBytes(12).toString("hex");

let ownerUrl = "";
let appUrl = "";
let owner: PrismaClient;
let app: PrismaClient;
const pools: Pool[] = [];

function prisma(url: string) {
  const pool = new Pool({ connectionString: url });
  pools.push(pool);
  return new PrismaClient({ adapter: new PrismaPg(pool) });
}

async function sql(url: string, query: string, params: unknown[] = []) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(query, params);
  } finally {
    await client.end();
  }
}

async function sqlError(url: string, query: string) {
  try {
    await sql(url, query);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe.skipIf(!enabled)("auditoria no Postgres", () => {
  beforeAll(async () => {
    const admin = ADMIN_URL as string;
    await sql(admin, `CREATE DATABASE "${DB_NAME}"`);
    ownerUrl = withDatabase(admin, DB_NAME);
    const migrate = spawnSync("bunx", ["--bun", "prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: ownerUrl },
      encoding: "utf8",
    });
    if (migrate.status !== 0) throw new Error(`migrate deploy falhou:\n${migrate.stdout}\n${migrate.stderr}`);

    const client = new Client({ connectionString: ownerUrl });
    await client.connect();
    await provisionAppRole(client, APP_ROLE, APP_PASSWORD);
    await client.end();

    const parsed = new URL(ownerUrl);
    parsed.username = APP_ROLE;
    parsed.password = APP_PASSWORD;
    appUrl = parsed.toString();
    owner = prisma(ownerUrl);
    app = prisma(appUrl);
  }, 120_000);

  afterAll(async () => {
    await Promise.allSettled([owner?.$disconnect(), app?.$disconnect()]);
    await Promise.allSettled(pools.map((pool) => pool.end()));
    const admin = ADMIN_URL as string;
    await sql(admin, `DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
    await sql(admin, `DROP ROLE IF EXISTS "${APP_ROLE}"`);
  });

  test("o banco preenche seq, prevHash, hash e occurredAt (ignora o que o cliente manda)", async () => {
    const forged = await app.auditLog.create({
      data: {
        actorType: "user",
        actorLabel: "Teste",
        action: "test.forged",
        seq: BigInt(999),
        hash: "forjado",
        prevHash: "forjado",
        occurredAt: new Date("2000-01-01T00:00:00Z"),
      },
    });
    expect(forged.seq).toBe(BigInt(1));
    expect(forged.prevHash).toBe("0".repeat(64));
    expect(forged.hash).not.toBe("forjado");
    expect(forged.occurredAt.getFullYear()).toBeGreaterThan(2020);
  });

  test("UPDATE, DELETE e TRUNCATE falham para o papel da aplicação e para o dono", async () => {
    for (const url of [appUrl, ownerUrl]) {
      expect(await sqlError(url, `UPDATE "AuditLog" SET "action" = 'x'`)).not.toBeNull();
      expect(await sqlError(url, `DELETE FROM "AuditLog"`)).not.toBeNull();
      expect(await sqlError(url, `TRUNCATE "AuditLog"`)).not.toBeNull();
    }
    expect(await sqlError(ownerUrl, `DELETE FROM "AuditLog"`)).toContain("somente inserção");
    const { rows } = await sql(ownerUrl, `SELECT count(*)::int AS n FROM "AuditLog"`);
    expect(rows[0].n).toBeGreaterThan(0);
  });

  test("o papel da aplicação não consegue desligar o trigger", async () => {
    expect(await sqlError(appUrl, `ALTER TABLE "AuditLog" DISABLE TRIGGER ALL`)).toContain("must be owner");
  });

  test("falha no meio da transação: nem o dado nem o log ficam", async () => {
    const email = `rollback-${suffix}@ufsj.edu.br`;
    await expect(
      app.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { email, role: "STUDENT" } });
        await audit(tx, { action: "user.create", entityType: "User", entityId: user.id, actor: { type: "system", label: "teste" } });
        throw new Error("falha depois de gravar");
      }),
    ).rejects.toThrow("falha depois de gravar");
    expect(await app.user.findUnique({ where: { email } })).toBeNull();
    expect(await app.auditLog.count({ where: { action: "user.create" } })).toBe(0);
  });

  test("falha ao gravar o log desfaz a alteração", async () => {
    const email = `audit-fail-${suffix}@ufsj.edu.br`;
    await expect(
      app.$transaction(async (tx) => {
        await tx.user.create({ data: { email, role: "STUDENT" } });
        await audit(tx, { action: "Ação Inválida", actor: { type: "system", label: "teste" } });
      }),
    ).rejects.toThrow(/fora do padrão/);
    expect(await app.user.findUnique({ where: { email } })).toBeNull();
  });

  test("inserções concorrentes não bifurcam a cadeia", async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        app.$transaction(async (tx) =>
          audit(tx, { action: "test.concurrent", entityId: String(i), actor: { type: "system", label: "teste" } }),
        ),
      ),
    );
    const result = await verifyChain(prismaChainReader(app));
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(Number((await app.auditLog.count())));
  });

  test("evento do worker-ia (SQL puro, como em worker-ia/src/audit.py) entra na cadeia", async () => {
    await sql(
      appUrl,
      `INSERT INTO "AuditLog" ("id","actorType","actorLabel","action","entityType","entityId","changes","metadata","outcome")
       VALUES ($1,'worker','worker-ia','certificate.ai_analysis.complete','Certificate','c1',$2,$3,'success')`,
      [`ia_${suffix}`, JSON.stringify({ aiStatus: { before: "PROCESSING", after: "COMPLETED" } }), JSON.stringify({ jobId: "1" })],
    );
    expect((await verifyChain(prismaChainReader(app))).ok).toBe(true);
  });

  test("purga por retenção: só via audit_purge, com âncora que a verificação aceita", async () => {
    const before = await app.auditLog.count();
    const { rows } = await sql(appUrl, `SELECT audit_purge(now() + interval '1 minute') AS deleted`);
    expect(Number(rows[0].deleted)).toBe(before);
    const remaining = await app.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(remaining.map((row) => row.action)).toEqual(["audit.purge"]);
    expect((remaining[0].metadata as { deleted: number }).deleted).toBe(before);
    await app.$transaction(async (tx) => audit(tx, { action: "test.after_purge", actor: { type: "system", label: "teste" } }));
    expect((await verifyChain(prismaChainReader(app))).ok).toBe(true);
  });

  test("audit:verify aponta o registro adulterado (alteração feita por fora, com o trigger desligado)", async () => {
    await app.$transaction(async (tx) =>
      audit(tx, { action: "test.tamper", metadata: { valor: "original" }, actor: { type: "system", label: "teste" } }),
    );
    const target = await app.auditLog.findFirstOrThrow({ where: { action: "test.tamper" } });
    await sql(ownerUrl, `ALTER TABLE "AuditLog" DISABLE TRIGGER audit_log_guard_row`);
    await sql(ownerUrl, `UPDATE "AuditLog" SET "metadata" = '{"valor":"adulterado"}' WHERE "id" = $1`, [target.id]);
    await sql(ownerUrl, `ALTER TABLE "AuditLog" ENABLE TRIGGER audit_log_guard_row`);

    const result = await verifyChain(prismaChainReader(app));
    expect(result.ok).toBe(false);
    expect(result.problem).toMatchObject({ seq: target.seq.toString(), reason: "hash" });
  });
});
