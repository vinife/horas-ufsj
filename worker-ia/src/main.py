from __future__ import annotations

import asyncio
import logging
import os
import signal
from typing import Any

from bullmq import Worker
from redis.asyncio import Redis

from src.config import Config
from src.database import Database
from src.drive_service import DriveService
from src.gemini_service import SUPPORTED_MIME_TYPES, CertificateContext, GeminiService
from src.heartbeat import run_heartbeat
from src.logging_setup import current_job_id, setup_logging
from src.rules import compute_suggested_hours, decide, merge_hour_rules

logger = logging.getLogger(__name__)
setup_logging()


class DocumentError(Exception):
    """Problema no arquivo enviado: não adianta tentar de novo."""


class CertificateProcessor:
    """
    Fluxo de um job (Fase 1 — a única ativa):
      1. Lê o certificado + contexto (aluno, tipo, projeto de extensão) no Postgres.
      2. Baixa o arquivo do Google Drive.
      3. Gemini transcreve e emite um parecer estruturado segundo as INs do curso.
      4. Python aplica a tabela do Anexo I (horas/tetos) e decide a sugestão.
      5. Grava ai* no Certificate; o admin revisa no painel do horas-ufsj.

    As Fases 2/3 (dataset de treino e modelo fine-tunado) estão comentadas;
    ver ARQUITETURA_3_FASES.md.
    """

    def __init__(self, config: Config):
        self.config = config
        self.drive = DriveService(config)
        self.gemini = GeminiService(config)
        self.database = Database(config.prisma_db_url)

    async def process_job(self, job: Any, token: str) -> dict[str, Any]:
        current_job_id.set(str(job.id))
        data = getattr(job, "data", None) or {}
        certificate_id = data.get("certificate_id")
        logger.info("Job %s recebido (certificado %s)", job.id, certificate_id)

        if not certificate_id:
            logger.error("Job %s não contém certificate_id.", job.id)
            return {"status": "error", "message": "ID do certificado ausente no job."}

        try:
            return await self._process(certificate_id, job_id=str(job.id))
        except DocumentError as exc:
            # Erro definitivo do arquivo: registra e encerra sem retentar.
            logger.warning("Certificado %s: %s", certificate_id, exc)
            await self.database.mark_failed(certificate_id, str(exc), job_id=str(job.id))
            return {"status": "FAILED", "message": str(exc)}
        except Exception as exc:
            logger.exception("Erro ao processar o job %s", job.id)
            await self.database.mark_failed(
                certificate_id,
                f"Falha na análise automática ({type(exc).__name__}). "
                "Revise o certificado manualmente.",
                job_id=str(job.id),
            )
            raise  # BullMQ aplica as retentativas configuradas no produtor

    async def _process(self, certificate_id: str, job_id: str | None = None) -> dict[str, Any]:
        certificate = await self.database.get_certificate(certificate_id)
        if not certificate:
            logger.error("Certificado %s não encontrado no banco.", certificate_id)
            return {"status": "error", "message": "Certificado não encontrado."}

        await self.database.set_processing_status(certificate_id)

        drive_file_id = certificate.get("fileId")
        if not drive_file_id:
            raise DocumentError("Certificado sem arquivo associado no Google Drive.")

        file_bytes, mime_type = await asyncio.to_thread(
            self.drive.download_file, drive_file_id
        )
        if mime_type not in SUPPORTED_MIME_TYPES:
            raise DocumentError(
                f"Formato de arquivo não suportado pela análise automática ({mime_type}). "
                "Envie PDF ou imagem (PNG, JPEG, WEBP, HEIC)."
            )
        if len(file_bytes) > self.config.max_file_bytes:
            raise DocumentError(
                f"Arquivo muito grande para a análise automática "
                f"({len(file_bytes) / 1024 / 1024:.1f} MB)."
            )

        certificate_type = (
            "EXTENSAO" if certificate.get("certificatetype") == "EXTENSAO" else "COMPLEMENTAR"
        )
        context = CertificateContext(
            certificate_type=certificate_type,
            student_name=certificate.get("studentName"),
            declared_title=certificate.get("title"),
            project_title=certificate.get("projectTitle"),
            coordinator_name=certificate.get("coordinatorName"),
            coordinator_institution=certificate.get("coordinatorInstitution"),
        )

        # Valores em vigor (Configurações → Horas) sobre a tabela padrão do Anexo I.
        hour_rules = merge_hour_rules(await self.database.get_hour_settings())

        result = await self.gemini.analyze_certificate_file(
            file_bytes=file_bytes, mime_type=mime_type, context=context, hour_rules=hour_rules
        )

        # ===== Fase 3: segunda camada com modelo tunado — DESATIVADA =====
        # Para reativar: descomente aqui, `validate_certificate_with_tuned_model`
        # em gemini_service.py e o bloco de Fases 2/3 em database.py.
        #
        # tuned_model_name = await self.database.get_tuned_text_model()
        # if tuned_model_name and result.get("raw_text"):
        #     logger.info("[Fase 3] Refinando com modelo tunado %s", tuned_model_name)
        #     tuned_result = await self.gemini.validate_certificate_with_tuned_model(
        #         certificate_text=result["raw_text"],
        #         tuned_model_name=tuned_model_name,
        #         context=context,
        #     )
        #     if tuned_result:
        #         tuned_result["base_result"] = result
        #         result = tuned_result

        hour_type = result.get("complementar_hour_type")
        already_approved = 0
        if certificate_type == "COMPLEMENTAR" and hour_type:
            already_approved = await self.database.get_approved_hours_by_type(
                certificate["userId"], hour_type, certificate_id
            )

        suggested_hours, hour_notes = compute_suggested_hours(
            certificate_type=certificate_type,
            hour_type=hour_type,
            hours_on_document=result.get("hours_on_document"),
            units=result.get("units"),
            already_approved_hours=already_approved,
            rules=hour_rules,
        )
        decision = decide(
            valid=result.get("valid"),
            confidence=result.get("confidence"),
            suggested_hours=suggested_hours,
            min_confidence=self.config.min_confidence,
        )

        reasons = [*result["reasons"], *hour_notes]
        feedback = "\n".join(f"- {r}" for r in reasons) or None

        result.update(
            suggested_hours=suggested_hours,
            hour_notes=hour_notes,
            already_approved_hours_same_type=already_approved,
            decision=decision,
        )
        await self.database.save_ai_result(
            certificate_id,
            decision=decision,
            title=result.get("title"),
            hours=suggested_hours,
            hour_type=hour_type,
            feedback=feedback,
            raw=result,
            job_id=job_id,
        )

        logger.info(
            "Certificado %s: decisão=%s tipo=%s/%s horas=%s confiança=%.2f modelo=%s",
            certificate_id,
            decision,
            certificate_type,
            hour_type,
            suggested_hours,
            result.get("confidence", 0.0),
            result.get("model_used"),
        )
        return {"status": decision, "title": result.get("title"), "hours": suggested_hours}

    async def process_ai_evaluation_job(self, job: Any, token: str) -> dict[str, Any]:
        current_job_id.set(str(job.id))
        data = getattr(job, "data", None) or {}
        evaluation_id = data.get("evaluation_id")
        if not evaluation_id:
            logger.error("Job de avaliação sem evaluation_id")
            return {"status": "error", "message": "ID da amostra ausente."}

        try:
            sample = await self.database.get_ai_evaluation(evaluation_id)
            if not sample:
                return {"status": "error", "message": "Amostra não encontrada."}
            await self.database.set_ai_evaluation_status(evaluation_id, "PROCESSING")
            file_bytes = sample.get("fileBytes")
            mime_type = sample.get("mimeType") or ""
            if not file_bytes or mime_type not in SUPPORTED_MIME_TYPES:
                raise DocumentError("Anexo ausente ou formato de arquivo não aceito pela IA.")
            if len(file_bytes) > self.config.max_file_bytes:
                raise DocumentError("Anexo maior que o limite aceito pela IA.")

            hour_rules = merge_hour_rules(await self.database.get_hour_settings())
            context = CertificateContext(
                certificate_type="COMPLEMENTAR",
                student_name=sample.get("studentName"),
                declared_title=sample.get("subject"),
            )
            result = await self.gemini.analyze_certificate_file(
                file_bytes=file_bytes,
                mime_type=mime_type,
                context=context,
                hour_rules=hour_rules,
            )
            hour_type = result.get("complementar_hour_type")
            student_id = await self.database.get_user_id_by_email(sample.get("studentEmail") or "")
            already_approved = 0
            if student_id and hour_type:
                already_approved = await self.database.get_approved_hours_by_type(
                    student_id, hour_type, evaluation_id
                )
            suggested_hours, hour_notes = compute_suggested_hours(
                certificate_type="COMPLEMENTAR",
                hour_type=hour_type,
                hours_on_document=result.get("hours_on_document"),
                units=result.get("units"),
                already_approved_hours=already_approved,
                rules=hour_rules,
            )
            decision = decide(
                valid=result.get("valid"),
                confidence=result.get("confidence"),
                suggested_hours=suggested_hours,
                min_confidence=self.config.min_confidence,
            )
            result.update(
                suggested_hours=suggested_hours,
                hour_notes=hour_notes,
                already_approved_hours_same_type=already_approved,
                decision=decision,
            )
            feedback = "\n".join(f"- {reason}" for reason in [*result["reasons"], *hour_notes]) or None
            await self.database.save_ai_evaluation_result(
                evaluation_id,
                decision=decision,
                title=result.get("title"),
                hours=suggested_hours,
                hour_type=hour_type,
                feedback=feedback,
                raw=result,
                job_id=str(job.id),
            )
            logger.info("Amostra de avaliação %s concluída: decisão=%s", evaluation_id, decision)
            return {"status": decision, "title": result.get("title"), "hours": suggested_hours}
        except DocumentError as exc:
            await self.database.mark_ai_evaluation_failed(evaluation_id, str(exc), job_id=str(job.id))
            return {"status": "FAILED", "message": str(exc)}
        except Exception as exc:
            logger.exception("Falha ao analisar amostra de avaliação %s", evaluation_id)
            await self.database.mark_ai_evaluation_failed(
                evaluation_id,
                f"Falha na análise automática ({type(exc).__name__}).",
                job_id=str(job.id),
            )
            raise


async def main() -> None:
    config = Config()
    if not config.gemini_api_key.strip():
        logger.critical(
            "GEMINI_API_KEY não definida. Adicione-a ao .env da raiz do monorepo "
            "(modelo: .env.example) e recrie o container: docker compose up -d worker"
        )
        raise SystemExit(1)
    processor = CertificateProcessor(config)

    # Tentativas/backoff são definidos pelo produtor (horas-ufsj/lib/queue.ts).
    worker = Worker(
        config.queue_name,
        processor.process_job,
        {"connection": config.redis_url, "concurrency": 1},
    )
    evaluation_worker = (
        Worker(
            "avaliacao-ia",
            processor.process_ai_evaluation_job,
            {"connection": config.redis_url, "concurrency": 1},
        )
        if config.ai_email_evaluation_enabled
        else None
    )
    logger.info(
        "Worker ouvindo a fila '%s' (modelo %s, fallback %s)",
        config.queue_name,
        config.vision_model,
        config.fallback_model,
    )

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:  # Windows
            pass

    heartbeat_redis = Redis.from_url(config.redis_url)
    heartbeat = asyncio.create_task(
        run_heartbeat(heartbeat_redis, {"queue": config.queue_name, "pid": os.getpid()}, stop)
    )

    try:
        await stop.wait()
    finally:
        logger.info("Encerrando worker...")
        await worker.close()
        if evaluation_worker:
            await evaluation_worker.close()
        await heartbeat
        await heartbeat_redis.aclose()


if __name__ == "__main__":
    asyncio.run(main())
