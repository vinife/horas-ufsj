from __future__ import annotations

import json
import base64
import logging
from typing import Any
from google.oauth2 import service_account
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
from src.config import Config

logger = logging.getLogger(__name__)


class DriveService:
    def __init__(self, config: Config):
        """
        Inicializa o cliente do Google Drive decodificando Base64,
        lendo JSON cru ou apontando para o arquivo físico configurado.
        """
        # Escopo estrito para leitura (Menor Privilégio)
        scopes = ["https://www.googleapis.com/auth/drive.readonly"]
        self.drive_id = (
            config.drive_folder_id
        )  # Guardado caso precise validar a pasta pai
        self.credentials = None

        try:
            # 1. Tenta carregar via string Base64 (Igual ao Next.js)
            if config.google_service_account_base64:
                logger.info("DriveService: Carregando credenciais via BASE64...")
                decoded = base64.b64decode(config.google_service_account_base64).decode(
                    "utf-8"
                )
                info = json.loads(decoded)
                self.credentials = (
                    service_account.Credentials.from_service_account_info(
                        info, scopes=scopes
                    )
                )

            # 2. Tenta carregar via string JSON direta
            elif (
                config.google_application_credentials
                and config.google_application_credentials.strip().startswith("{")
            ):
                logger.info("DriveService: Carregando credenciais via JSON String...")
                info = json.loads(config.google_application_credentials)
                self.credentials = (
                    service_account.Credentials.from_service_account_info(
                        info, scopes=scopes
                    )
                )

            # 3. Fallback para caminho de arquivo físico
            elif config.drive_service_account_file:
                logger.info(
                    f"DriveService: Carregando credenciais via arquivo: {config.drive_service_account_file}"
                )
                self.credentials = (
                    service_account.Credentials.from_service_account_file(
                        config.drive_service_account_file, scopes=scopes
                    )
                )
            else:
                raise ValueError(
                    "Nenhuma credencial válida do Google (Base64, JSON ou Arquivo) foi fornecida na Configuração."
                )

            # Constrói o cliente da API v3 do Drive
            self.client = build(
                "drive", "v3", credentials=self.credentials, cache_discovery=False
            )
            logger.info(
                "✅ DriveService: Cliente Google Drive instanciado com sucesso."
            )

        except Exception as e:
            logger.error(
                f"❌ DriveService: Falha crítica na inicialização das credenciais: {e}"
            )
            raise e

    def download_file(self, file_id: str) -> tuple[bytes, str]:
        """
        Baixa o conteúdo binário de um arquivo do Drive e retorna seus bytes e o MimeType.
        Suporta Shared Drives da instituição nativamente.
        """
        logger.info(f"DriveService: Iniciando download do arquivo {file_id}...")
        try:
            # Obtém os metadados primeiro para capturar o MimeType real
            mime_type = self._get_mime_type(file_id)

            # Executa a requisição do binário mapeando a flag de Shared Drives
            request = self.client.files().get_media(
                fileId=file_id, supportsAllDrives=True
            )
            file_bytes = request.execute()

            logger.info(
                f"✅ DriveService: Download concluído com sucesso ({len(file_bytes)} bytes)."
            )
            return file_bytes, mime_type

        except HttpError as error:
            logger.error(
                f"❌ DriveService: Erro de API do Google ao baixar {file_id}: {error.reason}"
            )
            if error.resp.status == 404:
                raise FileNotFoundError(
                    f"Arquivo {file_id} não foi encontrado ou a conta de serviço não tem acesso a ele (404)."
                ) from error
            raise error
        except Exception as e:
            logger.error(
                f"❌ DriveService: Erro inesperado no download do arquivo {file_id}: {e}"
            )
            raise e

    def _get_mime_type(self, file_id: str) -> str:
        """Busca o MimeType do arquivo garantindo compatibilidade com Drives Compartilhados."""
        try:
            metadata = (
                self.client.files()
                .get(fileId=file_id, fields="mimeType", supportsAllDrives=True)
                .execute()
            )
            return metadata.get("mimeType", "application/octet-stream")
        except HttpError as error:
            logger.error(
                f"❌ DriveService: Falha ao buscar metadados do arquivo {file_id}: {error.reason}"
            )
            raise error
