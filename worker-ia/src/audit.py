"""Trilha de auditoria do worker-ia (tabela "AuditLog" do app; README → "Auditoria").

O worker grava UM evento por análise, na MESMA transação em que altera as
colunas ``ai*`` do certificado:

- ``certificate.ai_analysis.complete`` (outcome ``success``);
- ``certificate.ai_analysis.fail`` (outcome ``error``).

``changes`` só traz os campos de decisão (antes → depois). Texto livre
(``aiFeedback``) e o resultado bruto (``aiRaw``) não entram: podem conter
dados pessoais do documento.

Análises da fila temporária `avaliacao-ia` também são gravadas para
`AiEvaluationReview`, na mesma transação do resultado. seq, prevHash, hash e
occurredAt são preenchidos pelo trigger do banco (cadeia de hash).
"""

from __future__ import annotations

import uuid
from typing import Any

from psycopg2.extras import Json

ACTOR_LABEL = "worker-ia"
AI_AUDIT_FIELDS = ("aiStatus", "aiDecision", "aiSuggestedHours", "aiSuggestedHourType")
MAX_REASON = 200

_INSERT_SQL = """
INSERT INTO "AuditLog"
  ("id", "actorType", "actorLabel", "action", "entityType", "entityId", "changes", "metadata", "outcome")
VALUES (%s, 'worker', %s, %s, 'Certificate', %s, %s, %s, %s);
"""
_INSERT_ENTITY_SQL = _INSERT_SQL.replace("'Certificate'", "%s")


def ai_changes(before: dict[str, Any] | None, after: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Só os campos de decisão que mudaram, no formato {campo: {before, after}}."""
    before = before or {}
    changes: dict[str, dict[str, Any]] = {}
    for field in AI_AUDIT_FIELDS:
        if field not in after:
            continue
        old, new = before.get(field), after[field]
        if old != new:
            changes[field] = {"before": old, "after": new}
    return changes


def insert_audit(
    cursor: Any,
    *,
    action: str,
    certificate_id: str,
    changes: dict[str, Any],
    metadata: dict[str, Any],
    outcome: str = "success",
    entity_type: str = "Certificate",
) -> None:
    base = (f"ia_{uuid.uuid4().hex}", ACTOR_LABEL, action)
    detail = (
        certificate_id,
        Json(changes) if changes else None,
        Json(metadata),
        outcome,
    )
    if entity_type == "Certificate":
        cursor.execute(_INSERT_SQL, (*base, *detail))
    else:
        cursor.execute(_INSERT_ENTITY_SQL, (*base, entity_type, *detail))


def short_reason(message: str) -> str:
    message = " ".join(message.split())
    return message if len(message) <= MAX_REASON else message[: MAX_REASON - 1] + "…"
