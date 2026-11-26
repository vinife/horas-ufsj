"""Heartbeat do worker-ia (mesmo esquema do mail-worker, lib/monitoring/heartbeat.ts).

- Redis ``worker-ia:heartbeat`` = JSON ``{at, queue, pid}`` com expiração de 30 s,
  lido em Configurações → Status;
- arquivo ``/tmp/alive`` tocado a cada batida, usado pelo healthcheck do Docker
  (``find /tmp/alive -mmin -1``), que não depende do Redis.

Falhas aqui são ignoradas: o heartbeat nunca derruba o worker.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

logger = logging.getLogger(__name__)

HEARTBEAT_KEY = "worker-ia:heartbeat"
HEARTBEAT_TTL_SECONDS = 30
HEARTBEAT_INTERVAL_SECONDS = 10
ALIVE_FILE = Path(os.getenv("ALIVE_FILE", "/tmp/alive"))


class RedisLike(Protocol):
    async def set(self, name: str, value: str, ex: int | None = None) -> Any: ...


def _now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def beat(redis: RedisLike | None, details: dict[str, Any], alive_file: Path = ALIVE_FILE) -> None:
    at = _now_iso()
    try:
        alive_file.write_text(at)
    except OSError:
        pass
    if redis is None:
        return
    try:
        await redis.set(HEARTBEAT_KEY, json.dumps({"at": at, **details}), ex=HEARTBEAT_TTL_SECONDS)
    except Exception:
        logger.debug("heartbeat: Redis indisponível", exc_info=True)


async def run_heartbeat(
    redis: RedisLike | None,
    details: dict[str, Any],
    stop: asyncio.Event,
    interval: float = HEARTBEAT_INTERVAL_SECONDS,
    alive_file: Path = ALIVE_FILE,
) -> None:
    """Bate até ``stop`` ser sinalizado."""
    while not stop.is_set():
        await beat(redis, details, alive_file)
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except TimeoutError:
            pass
