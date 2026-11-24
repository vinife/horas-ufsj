# worker-ia

Worker BullMQ que pré-analisa, com Gemini, os certificados enviados no `horas-ufsj`
(atividades complementares e extensão do curso de Ciência da Computação da UFSJ) e
grava sugestões de decisão, título, tipo e horas para o administrador revisar.

Faz parte do monorepo `horas-ufsj` e usa o `.env` da raiz (modelo: `../.env.example`).

```bash
uv sync
uv run python -m src.main
uv run pytest -q
```

Docker, arquitetura, contrato com o banco e regras: [CLAUDE.md](CLAUDE.md).
Plano de evolução (Fases 2 e 3, desativadas): [ARQUITETURA_3_FASES.md](ARQUITETURA_3_FASES.md).
