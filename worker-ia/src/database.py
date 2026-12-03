"""
Acesso ao PostgreSQL compartilhado com o app Next.js (horas-ufsj).

O schema é definido pelo Prisma em horas-ufsj/prisma/schema.prisma. Colunas
relevantes de "Certificate" escritas por este worker:
  aiStatus          AiStatus  (QUEUED | PROCESSING | COMPLETED | FAILED)
  aiDecision        Status    NOT NULL (PENDING | APPROVED | REJECTED)
  aiSuggestedTitle  text?
  aiSuggestedHours  int?
  aiSuggestedHourType ComplementarHourType? -> sugestão de tipo (só COMPLEMENTAR)
  aiFeedback        text?     -> texto exibido ao admin/aluno (NÃO é JSON)
  aiRaw             jsonb?    -> resultado técnico completo
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, cast

import psycopg2
from psycopg2.extensions import connection as PgConnection
from psycopg2.extras import Json, RealDictCursor

from src.audit import ai_changes, insert_audit, short_reason

# import csv
# import json

logger = logging.getLogger(__name__)


class Database:
    def __init__(self, database_url: str | None = None):
        self.database_url = database_url or os.getenv("DATABASE_URL")

    @contextmanager
    def _connect(self) -> Iterator[PgConnection]:
        # `with psycopg2.connect()` só faz commit/rollback, não fecha a conexão.
        conn = psycopg2.connect(self.database_url, cursor_factory=RealDictCursor)
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # Diagnóstico
    # ------------------------------------------------------------------
    def _ping(self) -> None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute("SELECT 1;")

    async def ping(self) -> None:
        """Levanta exceção se o banco não estiver acessível."""
        await asyncio.to_thread(self._ping)

    # ------------------------------------------------------------------
    # Leitura do certificado + contexto para a IA
    # ------------------------------------------------------------------
    def _get_certificate(self, certificate_id: str) -> dict[str, Any] | None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT c."id", c."title", c."fileId", c."certificatetype",
                       c."userId", c."extensionProjectId",
                       u."name" AS "studentName",
                       ep."title" AS "projectTitle",
                       ep."coordinatorName",
                       ep."coordinatorInstitution"
                FROM "Certificate" c
                JOIN "User" u ON u."id" = c."userId"
                LEFT JOIN "ExtensionProject" ep ON ep."id" = c."extensionProjectId"
                WHERE c."id" = %s;
                """,
                (certificate_id,),
            )
            return cast(dict[str, Any] | None, cursor.fetchone())

    async def get_certificate(self, certificate_id: str) -> dict[str, Any] | None:
        """Busca o certificado com nome do aluno e dados do projeto de extensão."""
        if not certificate_id:
            return None
        return await asyncio.to_thread(self._get_certificate, certificate_id)

    def _get_hour_settings(self) -> Any:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                'SELECT "value" FROM "SystemSetting" WHERE "key" = %s;', ("hours",)
            )
            row = cast(dict[str, Any] | None, cursor.fetchone())
            return row["value"] if row else None

    async def get_hour_settings(self) -> Any:
        """
        Configuração "hours" salva pelo admin (JSON) ou None. Em erro (ex.: banco
        sem a tabela ainda) devolve None e o worker usa os padrões de rules.py.
        """
        try:
            return await asyncio.to_thread(self._get_hour_settings)
        except Exception as exc:  # noqa: BLE001 — nunca derruba a análise
            logger.warning("Não foi possível ler a configuração de horas: %s", exc)
            return None

    # ------------------------------------------------------------------
    # Amostras da ferramenta temporária de avaliação por e-mail
    # ------------------------------------------------------------------
    def _get_ai_evaluation(self, evaluation_id: str) -> dict[str, Any] | None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                '''SELECT "id", "studentName", "studentEmail", "subject", "fileName",
                          "mimeType", "fileBytes", "aiStatus"
                   FROM "AiEvaluationReview" WHERE "id" = %s;''',
                (evaluation_id,),
            )
            row = cast(dict[str, Any] | None, cursor.fetchone())
            if row and row.get("fileBytes") is not None:
                row["fileBytes"] = bytes(row["fileBytes"])
            return row

    async def get_ai_evaluation(self, evaluation_id: str) -> dict[str, Any] | None:
        return await asyncio.to_thread(self._get_ai_evaluation, evaluation_id)

    def _set_ai_evaluation_status(self, evaluation_id: str, status: str, feedback: str | None = None) -> None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                '''UPDATE "AiEvaluationReview"
                   SET "aiStatus" = %s, "aiFeedback" = %s, "updatedAt" = NOW()
                   WHERE "id" = %s;''',
                (status, feedback, evaluation_id),
            )

    async def set_ai_evaluation_status(self, evaluation_id: str, status: str, feedback: str | None = None) -> None:
        await asyncio.to_thread(self._set_ai_evaluation_status, evaluation_id, status, feedback)

    def _save_ai_evaluation_result(
        self,
        evaluation_id: str,
        *,
        decision: str,
        title: str | None,
        hours: int | None,
        hour_type: str | None,
        feedback: str | None,
        raw: dict[str, Any],
        job_id: str | None = None,
    ) -> None:
        fields = ("aiStatus", "aiDecision", "aiSuggestedHours", "aiSuggestedHourType")
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                '''SELECT "aiStatus", "aiDecision", "aiSuggestedHours", "aiSuggestedHourType"
                   FROM "AiEvaluationReview" WHERE "id" = %s FOR UPDATE;''',
                (evaluation_id,),
            )
            before = cursor.fetchone()
            if before is None:
                return
            cursor.execute(
                '''UPDATE "AiEvaluationReview"
                   SET "aiStatus" = 'COMPLETED', "aiDecision" = %s, "aiSuggestedTitle" = %s,
                       "aiSuggestedHours" = %s, "aiSuggestedHourType" = %s,
                       "aiFeedback" = %s, "aiRaw" = %s, "updatedAt" = NOW()
                   WHERE "id" = %s;''',
                (decision, title, hours, hour_type, feedback, Json(raw), evaluation_id),
            )
            after = {
                "aiStatus": "COMPLETED",
                "aiDecision": decision,
                "aiSuggestedHours": hours,
                "aiSuggestedHourType": hour_type,
            }
            changes = {
                field: {"before": before[field], "after": after[field]}
                for field in fields
                if before[field] != after[field]
            }
            insert_audit(
                cursor,
                action="ai.evaluation.analysis.complete",
                certificate_id=evaluation_id,
                changes=changes,
                metadata={"jobId": job_id, "model": raw.get("model_used")},
                entity_type="AiEvaluationReview",
            )

    async def save_ai_evaluation_result(self, evaluation_id: str, **kwargs: Any) -> None:
        await asyncio.to_thread(self._save_ai_evaluation_result, evaluation_id, **kwargs)

    def _mark_ai_evaluation_failed(self, evaluation_id: str, message: str, job_id: str | None = None) -> None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                '''SELECT "aiStatus" FROM "AiEvaluationReview" WHERE "id" = %s FOR UPDATE;''',
                (evaluation_id,),
            )
            before = cursor.fetchone()
            if before is None:
                return
            cursor.execute(
                '''UPDATE "AiEvaluationReview" SET "aiStatus" = 'FAILED', "aiFeedback" = %s,
                   "updatedAt" = NOW() WHERE "id" = %s;''',
                (message[:1000], evaluation_id),
            )
            insert_audit(
                cursor,
                action="ai.evaluation.analysis.fail",
                certificate_id=evaluation_id,
                changes={"aiStatus": {"before": before["aiStatus"], "after": "FAILED"}},
                metadata={"jobId": job_id, "reason": short_reason(message)},
                outcome="error",
                entity_type="AiEvaluationReview",
            )

    async def mark_ai_evaluation_failed(self, evaluation_id: str, message: str, job_id: str | None = None) -> None:
        await asyncio.to_thread(self._mark_ai_evaluation_failed, evaluation_id, message, job_id)

    def _get_approved_hours_by_type(
        self, user_id: str, hour_type: str, exclude_certificate_id: str
    ) -> int:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT COALESCE(SUM("hours"), 0) AS total
                FROM "Certificate"
                WHERE "userId" = %s
                  AND "certificatetype" = 'COMPLEMENTAR'
                  AND "complementarHourType" = %s
                  AND "status" = 'APPROVED'
                  AND "id" <> %s;
                """,
                (user_id, hour_type, exclude_certificate_id),
            )
            row = cast(dict[str, Any] | None, cursor.fetchone())
            return int(row["total"]) if row else 0

    async def get_approved_hours_by_type(
        self, user_id: str, hour_type: str, exclude_certificate_id: str
    ) -> int:
        """Horas já aprovadas do aluno no tipo (para aplicar o teto total)."""
        return await asyncio.to_thread(
            self._get_approved_hours_by_type, user_id, hour_type, exclude_certificate_id
        )

    def _get_user_id_by_email(self, email: str) -> str | None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                'SELECT "id" FROM "User" WHERE LOWER("email") = LOWER(%s) AND "role" = \'STUDENT\' LIMIT 1;',
                (email,),
            )
            row = cursor.fetchone()
            return str(row["id"]) if row else None

    async def get_user_id_by_email(self, email: str) -> str | None:
        return await asyncio.to_thread(self._get_user_id_by_email, email)

    # ------------------------------------------------------------------
    # Escrita do resultado
    # ------------------------------------------------------------------
    def _set_processing_status(self, certificate_id: str) -> None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(
                'UPDATE "Certificate" SET "aiStatus" = \'PROCESSING\' WHERE "id" = %s;',
                (certificate_id,),
            )

    async def set_processing_status(self, certificate_id: str) -> None:
        """Muda o aiStatus do certificado para PROCESSING."""
        if certificate_id:
            await asyncio.to_thread(self._set_processing_status, certificate_id)

    _AI_FIELDS_SQL = (
        'SELECT "aiStatus", "aiDecision", "aiSuggestedHours", "aiSuggestedHourType" '
        'FROM "Certificate" WHERE "id" = %s FOR UPDATE;'
    )

    def _save_ai_result(
        self,
        certificate_id: str,
        decision: str,
        title: str | None,
        hours: int | None,
        hour_type: str | None,
        feedback: str | None,
        raw: dict[str, Any],
        job_id: str | None = None,
    ) -> None:
        # Uma transação: lê o estado anterior, grava o resultado e o evento de
        # auditoria. Se a auditoria falhar, o resultado também é desfeito.
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(self._AI_FIELDS_SQL, (certificate_id,))
            before = cursor.fetchone()
            cursor.execute(
                """
                UPDATE "Certificate"
                SET "aiStatus" = 'COMPLETED',
                    "aiDecision" = %s,
                    "aiSuggestedTitle" = %s,
                    "aiSuggestedHours" = %s,
                    "aiSuggestedHourType" = %s,
                    "aiFeedback" = %s,
                    "aiRaw" = %s
                WHERE "id" = %s;
                """,
                (decision, title, hours, hour_type, feedback, Json(raw), certificate_id),
            )
            insert_audit(
                cursor,
                action="certificate.ai_analysis.complete",
                certificate_id=certificate_id,
                changes=ai_changes(
                    dict(before) if before else None,
                    {
                        "aiStatus": "COMPLETED",
                        "aiDecision": decision,
                        "aiSuggestedHours": hours,
                        "aiSuggestedHourType": hour_type,
                    },
                ),
                metadata={"jobId": job_id, "model": raw.get("model_used")},
            )

    async def save_ai_result(
        self,
        certificate_id: str,
        *,
        decision: str,
        title: str | None,
        hours: int | None,
        hour_type: str | None,
        feedback: str | None,
        raw: dict[str, Any],
        job_id: str | None = None,
    ) -> None:
        """Grava o resultado da IA (aiStatus = COMPLETED) e o evento de auditoria."""
        await asyncio.to_thread(
            self._save_ai_result,
            certificate_id,
            decision,
            title,
            hours,
            hour_type,
            feedback,
            raw,
            job_id,
        )

    def _mark_failed(self, certificate_id: str, message: str, job_id: str | None = None) -> None:
        with self._connect() as conn, conn.cursor() as cursor:
            cursor.execute(self._AI_FIELDS_SQL, (certificate_id,))
            before = cursor.fetchone()
            if before is None:
                return
            cursor.execute(
                """
                UPDATE "Certificate"
                SET "aiStatus" = 'FAILED', "aiFeedback" = %s
                WHERE "id" = %s;
                """,
                (message, certificate_id),
            )
            insert_audit(
                cursor,
                action="certificate.ai_analysis.fail",
                certificate_id=certificate_id,
                changes=ai_changes(dict(before), {"aiStatus": "FAILED"}),
                metadata={"jobId": job_id, "reason": short_reason(message)},
                outcome="error",
            )

    async def mark_failed(self, certificate_id: str, message: str, job_id: str | None = None) -> None:
        """Marca a análise como FAILED (sem tocar nos demais campos) e audita."""
        if certificate_id:
            await asyncio.to_thread(self._mark_failed, certificate_id, message, job_id)

