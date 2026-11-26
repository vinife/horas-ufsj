from src.audit import ACTOR_LABEL, ai_changes, insert_audit, short_reason


class FakeCursor:
    def __init__(self):
        self.calls = []

    def execute(self, sql, params):
        self.calls.append((sql, params))


def test_ai_changes_so_os_campos_que_mudaram():
    before = {"aiStatus": "PROCESSING", "aiDecision": "PENDING", "aiSuggestedHours": None, "aiSuggestedHourType": None}
    after = {"aiStatus": "COMPLETED", "aiDecision": "PENDING", "aiSuggestedHours": 20, "aiSuggestedHourType": "EVENTOS"}
    assert ai_changes(before, after) == {
        "aiStatus": {"before": "PROCESSING", "after": "COMPLETED"},
        "aiSuggestedHours": {"before": None, "after": 20},
        "aiSuggestedHourType": {"before": None, "after": "EVENTOS"},
    }


def test_ai_changes_ignora_texto_livre():
    changes = ai_changes({}, {"aiStatus": "FAILED", "aiFeedback": "texto do documento", "aiRaw": {"x": 1}})
    assert set(changes) == {"aiStatus"}


def test_insert_audit_grava_como_worker_sem_hash():
    cursor = FakeCursor()
    insert_audit(cursor, action="certificate.ai_analysis.complete", certificate_id="c1", changes={}, metadata={"jobId": "7"})
    sql, params = cursor.calls[0]
    assert '"AuditLog"' in sql and "'worker'" in sql
    assert '"hash"' not in sql and '"seq"' not in sql  # preenchidos pelo trigger
    assert params[0].startswith("ia_")
    assert params[1:4] == (ACTOR_LABEL, "certificate.ai_analysis.complete", "c1")
    assert params[4] is None  # sem mudanças → NULL
    assert params[6] == "success"


def test_short_reason_corta_e_normaliza():
    assert short_reason("  a\n b  ") == "a b"
    assert len(short_reason("x" * 500)) == 200
