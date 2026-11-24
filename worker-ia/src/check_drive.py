#!/usr/bin/env python
"""
Diagnóstico: verifica se a conta de serviço consegue ler um arquivo do Drive,
usando exatamente as mesmas credenciais do worker (src.drive_service).

Uso:
    uv run python -m src.check_drive <FILE_ID>
"""

import logging
import sys

from src.config import Config
from src.drive_service import DriveService
from src.gemini_service import SUPPORTED_MIME_TYPES

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger(__name__)


def main(file_id: str) -> int:
    try:
        drive = DriveService(Config())
        metadata = (
            drive.client.files()
            .get(fileId=file_id, fields="name, mimeType, size", supportsAllDrives=True)
            .execute()
        )
    except Exception:
        logger.exception("❌ Erro ao acessar o arquivo %s", file_id)
        return 1

    mime = metadata.get("mimeType")
    logger.info(
        "✅ Arquivo encontrado: %s | mime=%s | bytes=%s",
        metadata.get("name"),
        mime,
        metadata.get("size"),
    )
    if mime not in SUPPORTED_MIME_TYPES:
        logger.warning("⚠️  Formato não suportado pela análise da IA: %s", mime)
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    raise SystemExit(main(sys.argv[1]))
