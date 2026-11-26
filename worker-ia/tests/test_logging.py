import json
import logging

from src.logging_setup import JsonFormatter, current_job_id


def _format(**extra):
    record = logging.LogRecord("src.main", logging.INFO, __file__, 1, "Job %s recebido", ("7",), None)
    for key, value in extra.items():
        setattr(record, key, value)
    return json.loads(JsonFormatter().format(record))


def test_linha_json_com_service_e_mensagem():
    line = _format()
    assert line["service"] == "worker-ia"
    assert line["level"] == "info"
    assert line["scope"] == "src.main"
    assert line["msg"] == "Job 7 recebido"
    assert line["time"].endswith("Z")


def test_inclui_job_id_do_contexto():
    token = current_job_id.set("42")
    try:
        assert _format()["jobId"] == "42"
    finally:
        current_job_id.reset(token)


def test_redige_segredos_em_extra():
    line = _format(api_key="abc", detalhes={"password": "x", "ok": 1})
    assert line["api_key"] == "[REDACTED]"
    assert line["detalhes"] == {"password": "[REDACTED]", "ok": 1}
