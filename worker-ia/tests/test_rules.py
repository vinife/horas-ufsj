import re
from pathlib import Path

import pytest

from src.rules import (
    HOUR_RULES,
    HOUR_TYPE_CODES,
    RULES_BY_CODE,
    compute_suggested_hours,
    decide,
    merge_hour_rules,
)

# worker-ia/tests/ -> raiz do monorepo horas-ufsj
NEXT_APP = Path(__file__).resolve().parents[2]


def test_hours_indicated_with_per_certificate_cap():
    hours, notes = compute_suggested_hours("COMPLEMENTAR", "PARTICIPACAO_EVENTOS", 40, None)
    assert hours == 15
    assert any("15h por certificado" in n for n in notes)


def test_fixed_hours_per_unit_and_total_cap():
    hours, _ = compute_suggested_hours("COMPLEMENTAR", "MONITORIA", None, 1)
    assert hours == 90
    hours, notes = compute_suggested_hours("COMPLEMENTAR", "MONITORIA", None, 3)
    assert hours == 180
    assert notes


def test_total_cap_considers_already_approved():
    hours, notes = compute_suggested_hours(
        "COMPLEMENTAR", "CURSOS_LIVRES_CC", 10, None, already_approved_hours=40
    )
    assert hours == 5
    assert any("restam 5h" in n for n in notes)


def test_missing_units_defaults_to_one():
    hours, notes = compute_suggested_hours("COMPLEMENTAR", "PET_GET", None, None)
    assert hours == 90
    assert notes


def test_iniciacao_cientifica_has_no_cap():
    hours, notes = compute_suggested_hours("COMPLEMENTAR", "INICIACAO_CIENTIFICA", None, 4)
    assert hours == 360
    assert not notes


def test_extensao_uses_document_hours_floor():
    assert compute_suggested_hours("EXTENSAO", None, 120.7, None)[0] == 120
    assert compute_suggested_hours("EXTENSAO", None, None, None)[0] is None


def test_unknown_type_and_missing_hours():
    assert compute_suggested_hours("COMPLEMENTAR", None, 10, None)[0] is None
    assert compute_suggested_hours("COMPLEMENTAR", "CURSO_IDIOMAS", None, None)[0] is None


@pytest.mark.parametrize(
    ("valid", "conf", "hours", "expected"),
    [
        (True, 0.9, 10, "APPROVED"),
        (True, 0.9, 0, "PENDING"),
        (True, 0.9, None, "PENDING"),
        (True, 0.3, 10, "PENDING"),
        (False, 0.9, None, "REJECTED"),
        (False, 0.3, None, "PENDING"),
        (None, 0.9, 10, "PENDING"),
    ],
)
def test_decide(valid, conf, hours, expected):
    assert decide(valid, conf, hours, min_confidence=0.6) == expected


@pytest.mark.skipif(not (NEXT_APP / "prisma/schema.prisma").exists(), reason="worker fora do monorepo horas-ufsj")
def test_codes_and_caps_match_next_app():
    schema = (NEXT_APP / "prisma/schema.prisma").read_text(encoding="utf-8")
    enum_body = re.search(r"enum ComplementarHourType \{(.*?)\}", schema, re.S).group(1)
    assert HOUR_TYPE_CODES == enum_body.split()

    caps_ts = (NEXT_APP / "lib/constants/complementar-hour-types.ts").read_text(
        encoding="utf-8"
    )
    caps_body = caps_ts.split("COMPLEMENTAR_HOUR_TYPE_CAPS")[1].split("COMPLEMENTAR_HOUR_TYPE_COUNTING")[0]
    next_caps = {
        code: None if value == "null" else int(value)
        for code, value in re.findall(r"(\w+): (null|\d+),", caps_body)
    }
    assert next_caps == {r.code: r.total_cap for r in HOUR_RULES}

    counting_body = caps_ts.split("COMPLEMENTAR_HOUR_TYPE_COUNTING")[1]
    next_counting = {
        code: (
            None if per_unit == "null" else int(per_unit),
            None if unit == "null" else unit.strip('"'),
            None if per_cert == "null" else int(per_cert),
        )
        for code, per_unit, unit, per_cert in re.findall(
            r"(\w+): \{ hoursPerUnit: (null|\d+), unit: (null|\"[^\"]*\"), perCertificateCap: (null|\d+) \},",
            counting_body,
        )
    }
    assert next_counting == {
        r.code: (r.hours_per_unit, r.unit, r.per_certificate_cap) for r in HOUR_RULES
    }


def test_merge_hour_rules_applies_admin_values_and_keeps_defaults():
    merged = merge_hour_rules(
        {
            "types": {
                "MONITORIA": {"totalCap": 270, "hoursPerUnit": 60, "unit": "disciplina"},
                "CURSO_IDIOMAS": {"totalCap": None},
                "DOACAO_SANGUE": {"totalCap": "abc", "perCertificateCap": -1},
            }
        }
    )
    assert merged["MONITORIA"].total_cap == 270
    assert merged["MONITORIA"].hours_per_unit == 60
    assert merged["MONITORIA"].unit == "disciplina"
    assert merged["MONITORIA"].label == RULES_BY_CODE["MONITORIA"].label
    assert merged["CURSO_IDIOMAS"].total_cap is None
    # Valores inválidos mantêm o padrão.
    assert merged["DOACAO_SANGUE"].total_cap == 30
    assert merged["DOACAO_SANGUE"].per_certificate_cap is None
    assert merged["PET_GET"] == RULES_BY_CODE["PET_GET"]
    assert merge_hour_rules(None) == RULES_BY_CODE


def test_compute_uses_merged_rules():
    rules = merge_hour_rules({"types": {"PARTICIPACAO_EVENTOS": {"perCertificateCap": None}}})
    hours, _ = compute_suggested_hours(
        "COMPLEMENTAR", "PARTICIPACAO_EVENTOS", 25, None, rules=rules
    )
    assert hours == 25


def test_libpq_url_strips_prisma_params():
    from src.config import libpq_url

    assert (
        libpq_url("postgresql://u:p%40x@h:5432/db?schema=public&sslmode=require")
        == "postgresql://u:p%40x@h:5432/db?sslmode=require"
    )
    assert libpq_url("postgresql://u:p@h/db") == "postgresql://u:p@h/db"
