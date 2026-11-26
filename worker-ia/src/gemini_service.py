from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from google import genai
from google.genai import errors, types

from src.config import Config
from src.rules import HOUR_TYPE_CODES, CertificateType, HourRule, render_hour_table

logger = logging.getLogger(__name__)

# Formatos aceitos inline pela API do Gemini para documentos/imagens.
SUPPORTED_MIME_TYPES = frozenset(
    {
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/heic",
        "image/heif",
    }
)


@dataclass(frozen=True)
class CertificateContext:
    """Dados confiáveis vindos do banco, usados para conferir o documento."""

    certificate_type: CertificateType
    student_name: str | None
    declared_title: str | None
    project_title: str | None = None
    coordinator_name: str | None = None
    coordinator_institution: str | None = None

    def to_prompt(self) -> str:
        lines = ["Contexto do envio (informado pelo sistema, confiável):"]
        if self.certificate_type == "EXTENSAO":
            lines.append(
                "- Tipo declarado: EXTENSAO (Formação em Extensão, IN 03/2024)."
            )
        else:
            lines.append(
                "- Tipo declarado: COMPLEMENTAR (Atividades Complementares, IN 01/2024)."
            )
        lines.append(f"- Nome do aluno: {self.student_name or 'não informado'}")
        if self.declared_title:
            lines.append(f"- Título informado pelo aluno: {self.declared_title}")
        if self.certificate_type == "EXTENSAO":
            lines.append(f"- Projeto de extensão: {self.project_title or 'não informado'}")
            lines.append(
                f"- Coordenador do projeto: {self.coordinator_name or 'não informado'}"
                f" ({self.coordinator_institution or 'instituição não informada'})"
            )
        return "\n".join(lines)


def _nullable(schema: dict[str, Any]) -> dict[str, Any]:
    return {**schema, "nullable": True}


# A ordem das propriedades importa: o modelo transcreve e coleta evidências antes
# de emitir o parecer (`reasons` -> `valid` -> `confidence`).
_PROPERTIES: dict[str, dict[str, Any]] = {
    "raw_text": {"type": "string", "description": "Todo o texto visível no documento."},
    "is_certificate": {
        "type": "boolean",
        "description": "É um certificado, declaração ou comprovante de atividade?",
    },
    "legible": {"type": "boolean"},
    "student_name_on_document": _nullable({"type": "string"}),
    "student_name_matches": _nullable({"type": "boolean"}),
    "issuer": _nullable({"type": "string", "description": "Quem emitiu/assinou."}),
    "activity_period": _nullable(
        {"type": "string", "description": "Data ou período da atividade, como no documento."}
    ),
    "has_signature": {"type": "boolean"},
    "signature_verifiable": _nullable(
        {
            "type": "boolean",
            "description": "Assinatura eletrônica com código/QR/link de verificação.",
        }
    ),
    "has_activity_report": _nullable(
        {
            "type": "boolean",
            "description": "Extensão: o documento descreve as atividades realizadas?",
        }
    ),
    "certificate_type": {"type": "string", "enum": ["EXTENSAO", "COMPLEMENTAR"]},
    "complementar_hour_type": _nullable({"type": "string", "enum": HOUR_TYPE_CODES}),
    "title": {"type": "string"},
    "hours_on_document": _nullable(
        {"type": "number", "description": "Carga horária impressa no documento."}
    ),
    "units": _nullable(
        {
            "type": "integer",
            "description": "Unidades comprovadas para regras de horas fixas "
            "(semestres, disciplinas, trabalhos, competições, doações...).",
        }
    ),
    "reasons": {"type": "array", "items": {"type": "string"}},
    "valid": _nullable({"type": "boolean"}),
    "confidence": {"type": "number"},
}

RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": _PROPERTIES,
    "required": [
        "is_certificate",
        "legible",
        "has_signature",
        "certificate_type",
        "title",
        "reasons",
        "valid",
        "confidence",
    ],
    "propertyOrdering": list(_PROPERTIES),
}


class GeminiService:
    def __init__(self, config: Config):
        self.client = genai.Client(
            api_key=config.gemini_api_key,
            # Retry automático com backoff para 429/5xx da API.
            http_options=types.HttpOptions(
                retry_options=types.HttpRetryOptions(attempts=config.api_retry_attempts)
            ),
        )
        self.vision_model = config.vision_model
        self.fallback_model = config.fallback_model
        self.rules = config.institution_rules
        self.text_rules = getattr(config, "institution_text_rules", None)
        self.max_output_tokens = config.max_output_tokens
        self.thinking_config = (
            types.ThinkingConfig(thinking_level=config.thinking_level)
            if config.thinking_level
            else None
        )

    def _models(self) -> list[str]:
        return list(dict.fromkeys(m for m in (self.vision_model, self.fallback_model) if m))

    def _system_instruction(self, hour_rules: Mapping[str, HourRule] | None) -> str:
        """Regras textuais + tabela do Anexo I com os valores em vigor."""
        if hour_rules is None or self.text_rules is None:
            return self.rules
        return f"{self.text_rules}\n\n{render_hour_table(hour_rules)}"

    def _structured_config(
        self, hour_rules: Mapping[str, HourRule] | None = None
    ) -> types.GenerateContentConfig:
        # Sem `temperature`: os modelos Gemini 3+ são calibrados para o padrão (1.0)
        # e valores baixos podem causar repetição/loop na geração.
        return types.GenerateContentConfig(
            system_instruction=self._system_instruction(hour_rules),
            response_mime_type="application/json",
            response_schema=RESPONSE_SCHEMA,
            max_output_tokens=self.max_output_tokens,
            thinking_config=self.thinking_config,
        )

    async def _generate(
        self, model: str, contents: Any, config: types.GenerateContentConfig
    ) -> Any | None:
        """Chama a API; devolve None (e loga) em erro para permitir fallback."""
        try:
            return await self.client.aio.models.generate_content(
                model=model, contents=contents, config=config
            )
        except errors.APIError as exc:
            logger.warning("Gemini %s falhou: %s %s", model, exc.code, exc.message)
            return None

    async def analyze_certificate_file(
        self,
        file_bytes: bytes,
        mime_type: str,
        context: CertificateContext,
        hour_rules: Mapping[str, HourRule] | None = None,
    ) -> dict[str, Any]:
        """
        Analisa o documento (imagem/PDF) em uma chamada: transcreve o texto e
        devolve o parecer estruturado conforme RESPONSE_SCHEMA.
        """
        prompt = (
            f"{context.to_prompt()}\n\n"
            "Tarefa: analise o documento anexo segundo as regras do curso e preencha "
            "todos os campos do schema."
        )
        document = types.Part.from_bytes(data=file_bytes, mime_type=mime_type)
        config = self._structured_config(hour_rules)

        for model in self._models():
            logger.info(
                "Gemini request: model=%s mime=%s size_bytes=%d",
                model,
                mime_type,
                len(file_bytes),
            )
            response = await self._generate(model, [document, prompt], config)
            result = self._extract_json(response)
            if self._is_meaningful(result):
                result["model_used"] = model
                return self._normalize(result, context)
            logger.warning(
                "Resposta vazia/incompleta do modelo %s: %s",
                model,
                json.dumps(self._summarize_response(response), ensure_ascii=True),
            )

        # Último recurso em 2 etapas: OCR livre -> classificação sobre o texto.
        raw_text = await self._extract_raw_text_fallback(file_bytes, mime_type)
        if not raw_text:
            return self._normalize(
                {"reasons": ["Não foi possível ler o documento automaticamente."]},
                context,
            )

        for model in self._models():
            response = await self._generate(
                model,
                f"{context.to_prompt()}\n\nTexto transcrito do documento:\n{raw_text}",
                config,
            )
            result = self._extract_json(response)
            if self._is_meaningful(result):
                result["raw_text"] = raw_text
                result["model_used"] = f"{model} (fallback OCR)"
                return self._normalize(result, context)

        return self._normalize(
            {
                "raw_text": raw_text,
                "reasons": ["Texto lido, mas a análise estruturada falhou."],
            },
            context,
        )

    async def _extract_raw_text_fallback(self, file_bytes: bytes, mime_type: str) -> str:
        prompt = (
            "Transcreva TODO o texto do documento anexo. "
            "Responda somente com o texto bruto, sem comentários."
        )
        config = types.GenerateContentConfig(
            max_output_tokens=self.max_output_tokens,
            thinking_config=self.thinking_config,
        )
        document = types.Part.from_bytes(data=file_bytes, mime_type=mime_type)
        for model in self._models():
            response = await self._generate(model, [document, prompt], config)
            text = getattr(response, "text", None) if response else None
            if isinstance(text, str) and text.strip():
                logger.info("Fallback OCR (%s) retornou %d caracteres", model, len(text))
                return text.strip()
        logger.warning("Fallback OCR não retornou texto")
        return ""

    # ------------------------------------------------------------------
    # Fase 3 (modelo fine-tunado) — DESATIVADA. Ver ARQUITETURA_3_FASES.md.
    # Mantido comentado para ser reativado quando o treinamento existir.
    # ------------------------------------------------------------------
    # async def validate_certificate_with_tuned_model(
    #     self,
    #     certificate_text: str,
    #     tuned_model_name: str,
    #     context: CertificateContext,
    # ) -> dict[str, Any]:
    #     """
    #     Segunda camada: reavalia o texto extraído com o modelo especializado.
    #     Reutiliza o mesmo schema/regras da Fase 1 para que o resultado seja
    #     intercambiável com `analyze_certificate_file`.
    #     """
    #     prompt = (
    #         f"{context.to_prompt()}\n\nTexto transcrito do documento:\n"
    #         f"{certificate_text}"
    #     )
    #     response = await self._generate(
    #         tuned_model_name, prompt, self._structured_config()
    #     )
    #     result = self._extract_json(response)
    #     if not self._is_meaningful(result):
    #         return {}
    #     result["raw_text"] = certificate_text
    #     result["model_used"] = tuned_model_name
    #     result["tuned_model_used"] = True
    #     return self._normalize(result, context)

    # ------------------------------------------------------------------
    # Parsing / normalização
    # ------------------------------------------------------------------
    def _extract_json(self, response: Any) -> dict[str, Any]:
        if response is None:
            return {}

        # Com response_schema em dict, a SDK costuma preencher `parsed` com um dict.
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, dict):
            return parsed
        model_dump = getattr(parsed, "model_dump", None)
        if callable(model_dump):
            data = model_dump()
            if isinstance(data, dict):
                return data

        try:
            text = response.text
        except Exception:  # SDK pode levantar se não houver candidatos
            text = None
        return self._try_parse_jsonish(text)

    @staticmethod
    def _try_parse_jsonish(value: Any) -> dict[str, Any]:
        if not isinstance(value, str) or not value.strip():
            return {}
        text = value.strip()
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return {}
        try:
            loaded = json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            return {}
        return loaded if isinstance(loaded, dict) else {}

    @staticmethod
    def _is_meaningful(result: dict[str, Any]) -> bool:
        return bool(result) and (
            result.get("valid") is not None or bool(result.get("reasons"))
        )

    @staticmethod
    def _normalize(result: dict[str, Any], context: CertificateContext) -> dict[str, Any]:
        """Garante tipos/valores esperados pelo restante do pipeline."""
        out = dict(result)

        valid = out.get("valid")
        out["valid"] = valid if isinstance(valid, bool) else None

        reasons = out.get("reasons")
        if isinstance(reasons, str):
            reasons = [reasons]
        out["reasons"] = [
            r.strip() for r in (reasons or []) if isinstance(r, str) and r.strip()
        ]

        if not isinstance(out.get("raw_text"), str):
            out["raw_text"] = ""
        title = out.get("title")
        out["title"] = title.strip() if isinstance(title, str) and title.strip() else None

        # O tipo do envio vem do banco; divergência do modelo vira apenas um aviso.
        detected_type = out.get("certificate_type")
        out["detected_certificate_type"] = detected_type
        out["certificate_type"] = context.certificate_type
        if detected_type and detected_type != context.certificate_type:
            out["reasons"].append(
                f"O documento parece ser do tipo {detected_type}, mas foi enviado como "
                f"{context.certificate_type}."
            )

        hour_type = out.get("complementar_hour_type")
        if context.certificate_type == "EXTENSAO" or hour_type not in HOUR_TYPE_CODES:
            out["complementar_hour_type"] = None

        try:
            out["confidence"] = min(max(float(out.get("confidence") or 0.0), 0.0), 1.0)
        except (TypeError, ValueError):
            out["confidence"] = 0.0

        return out

    @staticmethod
    def _summarize_response(response: Any) -> dict[str, Any]:
        if response is None:
            return {"error": "api_error"}
        candidates = getattr(response, "candidates", None) or []
        first = candidates[0] if candidates else None
        finish_reason = getattr(first, "finish_reason", None)
        usage = getattr(response, "usage_metadata", None)
        return {
            "has_candidates": bool(candidates),
            "finish_reason": str(finish_reason) if finish_reason else None,
            "prompt_feedback": str(getattr(response, "prompt_feedback", None)),
            "thoughts_tokens": getattr(usage, "thoughts_token_count", None),
            "output_tokens": getattr(usage, "candidates_token_count", None),
        }
