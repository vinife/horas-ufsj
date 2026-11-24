# Worker IA (BullMQ + Gemini). Build a partir da raiz do monorepo:
#   docker compose build worker
FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.12.22 /uv /usr/local/bin/uv

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH="/opt/venv/bin:$PATH"

WORKDIR /app

# Dependências em camada própria (só reconstrói se pyproject/uv.lock mudarem)
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY src ./src
COPY regras_instituicao.txt ./

RUN useradd --system --uid 1001 --no-create-home worker
USER worker

# SIGTERM é tratado em src/main.py (encerra o worker após o job atual)
CMD ["python", "-m", "src.main"]
