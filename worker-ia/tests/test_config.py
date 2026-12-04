import pytest

from src.config import _is_ai_email_evaluation_enabled


@pytest.mark.parametrize(
    ("app_env", "flag", "expected"),
    [
        ("development", "true", True),
        ("production", "true", False),
        ("development", "false", False),
        ("", "true", False),
    ],
)
def test_ai_email_evaluation_requires_development_and_explicit_flag(
    monkeypatch, app_env, flag, expected
):
    monkeypatch.setenv("APP_ENV", app_env)
    monkeypatch.setenv("AI_EMAIL_EVALUATION_ENABLED", flag)

    assert _is_ai_email_evaluation_enabled() is expected
