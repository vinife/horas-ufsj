"""Pipeline completo com fakes: verifica o que vai para cada coluna do banco."""

import asyncio
from types import SimpleNamespace

import pytest

from src.gemini_service import CertificateContext, GeminiService
from src.main import CertificateProcessor


class FakeDb:
    def __init__(self, certificate, approved=0, hour_settings=None):
        self.certificate = certificate
        self.approved = approved
        self.hour_settings = hour_settings
        self.saved = None
        self.failed = None
        self.processing = False

    async def get_certificate(self, _id):
        return self.certificate

    async def set_processing_status(self, _id):
        self.processing = True

    async def get_hour_settings(self):
        return self.hour_settings

    async def get_approved_hours_by_type(self, *_):
        return self.approved

    async def save_ai_result(self, certificate_id, **kwargs):
        self.saved = {"id": certificate_id, **kwargs}

    async def mark_failed(self, certificate_id, message, job_id=None):
        self.failed = message


class FakeGemini:
    def __init__(self, model_output):
        self.model_output = model_output
        self.context = None

    async def analyze_certificate_file(self, file_bytes, mime_type, context, hour_rules=None):
        self.context = context
        self.hour_rules = hour_rules
        return GeminiService._normalize(dict(self.model_output), context)


def make_processor(db, gemini, mime="application/pdf"):
    proc = CertificateProcessor.__new__(CertificateProcessor)
    proc.config = SimpleNamespace(min_confidence=0.6, max_file_bytes=1024)
    proc.database = db
    proc.gemini = gemini
    proc.drive = SimpleNamespace(download_file=lambda _id: (b"%PDF", mime))
    return proc


CERT = {
    "id": "c1",
    "title": "palestra.pdf",
    "fileId": "f1",
    "certificatetype": "COMPLEMENTAR",
    "userId": "u1",
    "studentName": "Maria Silva",
    "extensionProjectId": None,
}


def run(proc):
    return asyncio.run(proc.process_job(SimpleNamespace(id="j1", data={"certificate_id": "c1"}), "t"))


def test_complementar_approved_maps_to_prisma_columns():
    db = FakeDb(CERT, approved=20)
    gemini = FakeGemini(
        {
            "raw_text": "Certificado ... Maria Silva ... 20 horas",
            "certificate_type": "COMPLEMENTAR",
            "complementar_hour_type": "PARTICIPACAO_EVENTOS",
            "title": "Palestra: LLMs - SECOMP 2025",
            "hours_on_document": 20,
            "reasons": ["Certificado emitido pela organização com carga horária."],
            "valid": True,
            "confidence": 0.9,
        }
    )
    result = run(make_processor(db, gemini))

    assert gemini.context.student_name == "Maria Silva"
    assert db.processing
    saved = db.saved
    assert saved["decision"] == "APPROVED"
    assert saved["title"] == "Palestra: LLMs - SECOMP 2025"
    # 20h no documento -> teto 15h/cert -> teto total 30h com 20h já aprovadas = 10h
    assert saved["hours"] == 10 and isinstance(saved["hours"], int)
    assert isinstance(saved["feedback"], str) and saved["feedback"].startswith("- ")
    assert saved["raw"]["raw_text"].startswith("Certificado")
    assert saved["hour_type"] == "PARTICIPACAO_EVENTOS"
    assert result["status"] == "APPROVED"


def test_admin_configured_caps_are_applied():
    # Admin aumentou o limite por certificado de eventos para 40h e o total para 100h.
    settings = {"types": {"PARTICIPACAO_EVENTOS": {"perCertificateCap": 40, "totalCap": 100}}}
    db = FakeDb(CERT, approved=20, hour_settings=settings)
    gemini = FakeGemini(
        {
            "certificate_type": "COMPLEMENTAR",
            "complementar_hour_type": "PARTICIPACAO_EVENTOS",
            "title": "Palestra",
            "hours_on_document": 20,
            "reasons": ["ok"],
            "valid": True,
            "confidence": 0.9,
        }
    )
    run(make_processor(db, gemini))

    assert db.saved["hours"] == 20
    assert gemini.hour_rules["PARTICIPACAO_EVENTOS"].total_cap == 100


def test_extensao_ignores_hour_type_and_flags_type_mismatch():
    cert = {**CERT, "certificatetype": "EXTENSAO", "projectTitle": "Robótica nas escolas"}
    db = FakeDb(cert)
    gemini = FakeGemini(
        {
            "certificate_type": "COMPLEMENTAR",
            "complementar_hour_type": "PARTICIPACAO_EVENTOS",
            "title": "Palestra",
            "hours_on_document": 4,
            "reasons": ["Não é certificado de extensão."],
            "valid": False,
            "confidence": 0.95,
        }
    )
    run(make_processor(db, gemini))

    assert gemini.context.project_title == "Robótica nas escolas"
    assert db.saved["decision"] == "REJECTED"
    assert db.saved["hour_type"] is None
    assert "enviado como EXTENSAO" in db.saved["feedback"]


def test_unsupported_file_marks_failed_without_retry():
    db = FakeDb(CERT)
    result = run(make_processor(db, FakeGemini({}), mime="application/vnd.google-apps.document"))
    assert result["status"] == "FAILED"
    assert "não suportado" in db.failed
    assert db.saved is None


def test_unexpected_error_marks_failed_and_reraises():
    db = FakeDb(CERT)

    class Boom(FakeGemini):
        async def analyze_certificate_file(self, *a, **k):
            raise RuntimeError("x")

    with pytest.raises(RuntimeError):
        run(make_processor(db, Boom({})))
    assert isinstance(db.failed, str)


def test_normalize_handles_garbage():
    ctx = CertificateContext("COMPLEMENTAR", "A", None)
    out = GeminiService._normalize(
        {"valid": "yes", "reasons": "texto", "complementar_hour_type": "XYZ", "confidence": 7},
        ctx,
    )
    assert out["valid"] is None
    assert out["reasons"] == ["texto"]
    assert out["complementar_hour_type"] is None
    assert out["confidence"] == 1.0
    assert out["raw_text"] == ""
