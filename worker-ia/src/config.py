from __future__ import annotations

import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv

from src.rules import render_hour_table

# Modelo estável mais recente da família Flash (nov/2026). O `gemini-2.5-flash`
# foi descontinuado e passa a ser redirecionado pelo Google em 01/12/2026.
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"
DEFAULT_GEMINI_FALLBACK_MODEL = "gemini-3.6-flash"


def _env_str(name: str, default: str) -> str:
    """Como os.getenv, mas trata variável vazia (comum no docker compose) como ausente."""
    return os.getenv(name, "").strip() or default


def libpq_url(url: str) -> str:
    """
    Remove da DATABASE_URL os parâmetros que só o Prisma entende (ex.: `?schema=public`),
    que o libpq/psycopg2 rejeita. Permite usar o mesmo .env do app Next.
    """
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k not in _PRISMA_ONLY_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(query)))


_PRISMA_ONLY_PARAMS = frozenset(
    {"schema", "connection_limit", "pool_timeout", "pgbouncer", "statement_cache_size"}
)


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return default


class Config:
    def __init__(self) -> None:
        # Garante que o arquivo .env seja lido
        load_dotenv()

        self.redis_url = _env_str("REDIS_URL", "redis://localhost:6379")
        self.ai_email_evaluation_enabled = (
            os.getenv("AI_EMAIL_EVALUATION_ENABLED", "false").strip().lower() == "true"
            and os.getenv("NODE_ENV", "").strip().lower() != "production"
        )
        # Precisa ser igual ao QUEUE_NAME de horas-ufsj/lib/queue.ts
        self.queue_name = _env_str("QUEUE_NAME", "certificados")
        self.drive_service_account_file = os.getenv(
            "DRIVE_SERVICE_ACCOUNT_FILE", "/run/secrets/drive-service-account.json"
        )
        self.google_application_credentials = os.getenv(
            "GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/google-credentials.json"
        )
        self.google_service_account_base64 = os.getenv(
            "GOOGLE_SERVICE_ACCOUNT_BASE64", ""
        )
        self.drive_folder_id = os.getenv("GOOGLE_DRIVE_STUDENTS_FOLDER_ID", "")

        self.gemini_api_key = os.getenv("GEMINI_API_KEY", "")

        # Modelos Gemini (multimodais: imagem + PDF + saída JSON estruturada)
        self.vision_model = _env_str("GEMINI_VISION_MODEL", DEFAULT_GEMINI_MODEL)
        # Usado se o modelo principal falhar (erro de API ou resposta vazia)
        self.fallback_model = _env_str(
            "GEMINI_FALLBACK_MODEL", DEFAULT_GEMINI_FALLBACK_MODEL
        )
        # Nível de raciocínio dos modelos Gemini 3+: MINIMAL, LOW, MEDIUM, HIGH.
        # Vazio = padrão do modelo. LOW mantém custo/latência baixos.
        self.thinking_level = os.getenv("GEMINI_THINKING_LEVEL", "LOW").strip().upper()
        # Inclui tokens de raciocínio + raw_text; valor baixo trunca o JSON.
        self.max_output_tokens = _env_int("GEMINI_MAX_OUTPUT_TOKENS", 8192)
        self.api_retry_attempts = _env_int("GEMINI_RETRY_ATTEMPTS", 3)

        # Abaixo desta confiança a sugestão (aiDecision) fica PENDING
        self.min_confidence = _env_float("AI_MIN_CONFIDENCE", 0.6)
        # Limite de envio inline para a API do Gemini (~20 MB por requisição)
        self.max_file_bytes = _env_int("AI_MAX_FILE_BYTES", 18 * 1024 * 1024)

        # ---------------------------------------------------------------------
        # Fase 3 (modelo fine-tunado) — DESATIVADA. Ver ARQUITETURA_3_FASES.md.
        # Descomente quando o treinamento for de fato implementado.
        # ---------------------------------------------------------------------
        # self.tuned_text_model = os.getenv("GEMINI_TUNED_TEXT_MODEL", None)
        # self.use_tuned_model = os.getenv("USE_TUNED_MODEL", "false").lower() == "true"

        self.prisma_db_url = libpq_url(
            _env_str(
                "DATABASE_URL",
                "postgresql://ufsj_user:ufsj_password@localhost:5432/horas_ufsj_db",
            )
        )
        # Regras textuais; a tabela do Anexo I é anexada a cada job com os
        # valores em vigor (Configurações → Horas), em GeminiService.
        self.institution_text_rules = self._load_institution_rules()
        self.institution_rules = f"{self.institution_text_rules}\n\n{render_hour_table()}"

    def _load_institution_rules(self) -> str:
        """Regras textuais (IN 01/03/04) de `regras_instituicao.txt`."""
        default_path = os.path.join(
            os.path.dirname(__file__), "..", "regras_instituicao.txt"
        )
        rules_path = os.getenv("INSTITUTION_RULES_FILE", default_path)
        if not os.path.exists(rules_path):
            raise FileNotFoundError(
                f"Arquivo de regras não encontrado: {rules_path}. "
                "Sem ele a IA não conhece as normas do curso."
            )
        with open(rules_path, "r", encoding="utf-8") as f:
            text_rules = f.read().strip()
        return text_rules
