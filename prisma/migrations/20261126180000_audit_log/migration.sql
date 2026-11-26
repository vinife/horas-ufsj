-- Trilha de auditoria append-only com cadeia de hash (README → "Auditoria").
-- Substitui "SettingAuditLog" (os registros são copiados antes de apagá-la).

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('user', 'system', 'worker');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('success', 'denied', 'error');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "canViewAuditLog" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorType" "AuditActorType" NOT NULL,
    "actorId" TEXT,
    "actorLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "changes" JSONB,
    "metadata" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "requestId" TEXT,
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'success',
    "prevHash" TEXT NOT NULL DEFAULT '',
    "hash" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_seq_key" ON "AuditLog"("seq");

-- CreateIndex
CREATE INDEX "AuditLog_occurredAt_idx" ON "AuditLog"("occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_occurredAt_idx" ON "AuditLog"("entityType", "entityId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorId_occurredAt_idx" ON "AuditLog"("actorId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditLog_action_occurredAt_idx" ON "AuditLog"("action", "occurredAt");

-- ---------------------------------------------------------------------------
-- Forma canônica e hash de um registro.
--   canonical = jsonb de todas as colunas, exceto "prevHash" e "hash", em
--               texto (o jsonb do Postgres ordena as chaves de forma
--               determinística); occurredAt em UTC ISO 8601 com milissegundos.
--   hash      = sha256_hex(prevHash || '|' || canonical)
-- O primeiro registro da cadeia tem prevHash = 64 zeros. Esta é a ÚNICA
-- implementação: o trigger usa no INSERT e `bun run audit:verify` recalcula
-- com ela. Não mude sem migrar a verificação dos registros antigos.
-- ---------------------------------------------------------------------------
CREATE FUNCTION audit_row_canonical(r "AuditLog") RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object(
    'id', r."id",
    'seq', r."seq",
    'occurredAt', to_char(r."occurredAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'actorType', r."actorType"::text,
    'actorId', r."actorId",
    'actorLabel', r."actorLabel",
    'action', r."action",
    'entityType', r."entityType",
    'entityId', r."entityId",
    'changes', r."changes",
    'metadata', r."metadata",
    'ip', r."ip",
    'userAgent', r."userAgent",
    'requestId', r."requestId",
    'outcome', r."outcome"::text
  )::text
$$;

CREATE FUNCTION audit_row_hash(r "AuditLog") RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(r."prevHash" || '|' || audit_row_canonical(r), 'UTF8')), 'hex')
$$;

-- Dono da tabela (quem roda as migrations). Só ele pode gravar occurredAt
-- explícito (cópia de registros antigos) e só via audit_purge() apagar.
CREATE FUNCTION audit_table_owner() RETURNS name
LANGUAGE sql STABLE AS $$
  SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = '"AuditLog"'::regclass
$$;

-- BEFORE INSERT: serializa as inserções (a cadeia nunca bifurca) e preenche
-- seq, prevHash, hash e occurredAt — ignorando o que o cliente mandou.
CREATE FUNCTION audit_log_chain() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  last_seq bigint;
  last_hash text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('AuditLog.chain'));
  SELECT "seq", "hash" INTO last_seq, last_hash FROM "AuditLog" ORDER BY "seq" DESC LIMIT 1;
  NEW."seq" := COALESCE(last_seq, 0) + 1;
  NEW."prevHash" := COALESCE(last_hash, repeat('0', 64));
  IF NEW."occurredAt" IS NULL OR current_user <> audit_table_owner() THEN
    NEW."occurredAt" := date_trunc('milliseconds', clock_timestamp());
  ELSE
    NEW."occurredAt" := date_trunc('milliseconds', NEW."occurredAt");
  END IF;
  NEW."hash" := audit_row_hash(NEW);
  RETURN NEW;
END
$$;

-- UPDATE/DELETE/TRUNCATE: sempre bloqueados, exceto o DELETE feito por
-- audit_purge() (roda como dono e liga horas.audit_purge na transação).
CREATE FUNCTION audit_log_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('horas.audit_purge', true) = 'on'
     AND current_user = audit_table_owner() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditLog é somente inserção: % não é permitido', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_log_chain BEFORE INSERT ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_chain();

CREATE TRIGGER audit_log_guard_row BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard();

CREATE TRIGGER audit_log_guard_truncate BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard();

-- Purga por retenção: registra "audit.purge" (com o hash do último registro
-- apagado, a âncora da verificação) e apaga tudo até ele. Retorna quantos
-- registros apagou. Único caminho de exclusão; o papel da aplicação recebe
-- EXECUTE em scripts/db-provision.ts.
CREATE FUNCTION audit_purge(before timestamptz) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cutoff_seq bigint;
  anchor text;
  total bigint;
BEGIN
  IF before IS NULL THEN
    RAISE EXCEPTION 'audit_purge: informe a data limite';
  END IF;
  SELECT max("seq"), count(*) INTO cutoff_seq, total FROM "AuditLog" WHERE "occurredAt" < before;
  IF cutoff_seq IS NULL THEN
    RETURN 0;
  END IF;
  SELECT "hash" INTO anchor FROM "AuditLog" WHERE "seq" = cutoff_seq;

  INSERT INTO "AuditLog" ("id", "actorType", "actorLabel", "action", "metadata", "outcome")
  VALUES (
    'purge_' || replace(gen_random_uuid()::text, '-', ''),
    'system', 'audit_purge', 'audit.purge',
    jsonb_build_object(
      'before', to_char(before AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'deleted', total,
      'anchorSeq', cutoff_seq,
      'anchorHash', anchor
    ),
    'success'
  );

  PERFORM set_config('horas.audit_purge', 'on', true);
  DELETE FROM "AuditLog" WHERE "seq" <= cutoff_seq;
  PERFORM set_config('horas.audit_purge', 'off', true);
  RETURN total;
END
$$;

REVOKE ALL ON FUNCTION audit_purge(timestamptz) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Copia o histórico de "SettingAuditLog" (só nomes de campos, sem valores)
-- para a nova trilha, na ordem original, e apaga a tabela antiga.
-- ---------------------------------------------------------------------------
INSERT INTO "AuditLog" ("id", "occurredAt", "actorType", "actorId", "actorLabel", "action", "entityType", "entityId", "changes", "metadata", "outcome")
SELECT
  s."id",
  s."createdAt",
  'user',
  s."adminId",
  COALESCE(s."adminName", 'Admin removido'),
  'settings.' || s."key" || '.update',
  'SystemSetting',
  s."key",
  (SELECT jsonb_object_agg(field, jsonb_build_object('changed', true)) FROM unnest(s."changedFields") AS field),
  jsonb_build_object('migratedFrom', 'SettingAuditLog'),
  'success'
FROM "SettingAuditLog" s
ORDER BY s."createdAt", s."id";

-- DropTable
DROP TABLE "SettingAuditLog";
