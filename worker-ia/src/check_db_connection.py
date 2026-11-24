#!/usr/bin/env python
"""
Diagnóstico: verifica a conexão com o banco usando a mesma config do worker.

Uso:
    uv run python -m src.check_db_connection
"""

import asyncio
import logging

from src.config import Config
from src.database import Database

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")


async def main() -> int:
    db = Database(Config().prisma_db_url)
    try:
        await db.ping()
    except Exception as e:
        logging.error("❌ Falha na conexão com o banco: %s", e)
        return 1
    logging.info("✅ Conexão com o banco de dados OK.")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
