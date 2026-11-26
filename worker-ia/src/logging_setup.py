"""Log operacional do worker-ia: uma linha JSON por evento no stdout.

Mesmo formato dos serviços em TypeScript (lib/logger.ts): ``time``, ``level``,
``service`` ("worker-ia"), ``scope`` (módulo), ``msg`` e, durante um job,
``jobId``. Campos com nome de segredo em ``extra`` são redigidos. Não logue
o conteúdo do certificado nem dados pessoais.
"""

from __future__ import annotations

import contextvars
import json
import logging
import re
from datetime import UTC, datetime
from typing import Any

SERVICE = "worker-ia"
current_job_id: contextvars.ContextVar[str | None] = contextvars.ContextVar("current_job_id", default=None)

_SECRET = re.compile(
    r"(pass(word|wd)?|secret|token|private[-_]?key|api[-_]?key|authorization|credentials?|cookie)$", re.IGNORECASE
)
_STANDARD = set(logging.makeLogRecord({}).__dict__) | {"message", "asctime", "taskName"}


def _redact(value: Any, depth: int = 0) -> Any:
    if depth > 5:
        return "[…]"
    if isinstance(value, dict):
        return {k: "[REDACTED]" if _SECRET.search(str(k)) else _redact(v, depth + 1) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_redact(v, depth + 1) for v in value]
    if isinstance(value, str | int | float | bool) or value is None:
        return value
    return str(value)


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": record.levelname.lower(),
            "service": SERVICE,
            "scope": record.name,
            "msg": record.getMessage(),
        }
        job_id = current_job_id.get()
        if job_id:
            payload["jobId"] = job_id
        extra = {k: v for k, v in record.__dict__.items() if k not in _STANDARD and not k.startswith("_")}
        if extra:
            payload.update(_redact(extra))
        if record.exc_info:
            payload["error"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, default=str)


def setup_logging(level: int = logging.INFO) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
