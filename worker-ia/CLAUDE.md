# CLAUDE.md — worker-ia

Worker Python que faz a **pré-análise por IA** dos certificados enviados no app
`horas-ufsj` (Next.js + Prisma, na pasta pai deste worker — monorepo). O admin humano sempre toma a
decisão final; o worker só preenche as sugestões `ai*` da tabela `Certificate`.

## Comandos

```bash
uv sync                                   # instala deps (Python 3.14)
uv run python -m src.main                 # sobe o worker (escuta a fila BullMQ)
uv run pytest -q                          # testes (sem rede, sem banco)
uv run python -m src.check_db_connection  # diagnóstico do Postgres
uv run python -m src.check_drive <FILE_ID>  # diagnóstico do Google Drive
```

Sempre rode como módulo (`python -m src.x`) a partir de `worker-ia/`: os imports são `from src...`.

## Docker (a partir da raiz do monorepo)

```bash
# dev: só Postgres/Redis em 127.0.0.1; Next e worker rodam na máquina
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
# produção (veja ../README.md): caddy, postgres, redis, migrate, web, worker, mail-worker, backup
docker compose up -d --build
docker compose logs -f worker
```

A imagem é `worker-ia/Dockerfile` (python:3.14-slim + uv). O serviço `worker` só sobe
depois que o `migrate` termina — mudanças de schema chegam ao banco antes do worker novo.
Mudou o `schema.prisma` ou o enum? Ajuste o worker **no mesmo commit**.

## Fluxo de um job

1. `horas-ufsj/lib/queue.ts` publica `{certificate_id}` na fila BullMQ `certificados`
   (tentativas/backoff definidos lá, não aqui).
2. `src/main.py` (`CertificateProcessor`) lê o certificado + nome do aluno + projeto de
   extensão (`Database.get_certificate`), marca `aiStatus=PROCESSING`.
3. `src/drive_service.py` baixa o arquivo (conta de serviço, Shared Drives).
4. `src/gemini_service.py` envia arquivo + contexto ao Gemini com
   `system_instruction = regras_instituicao.txt + rules.render_hour_table()` e
   `RESPONSE_SCHEMA` (JSON estruturado). Fallback: modelo secundário → OCR + classificação.
5. `src/rules.py` calcula as horas **em Python** (tabela do Anexo I, tetos por certificado
   e totais, horas já aprovadas do aluno) e converte o parecer em `aiDecision`.
6. `Database.save_ai_result` grava; erros vão para `Database.mark_failed`. As duas
   gravam, **na mesma transação**, um evento na trilha de auditoria (`AuditLog`,
   `src/audit.py`): `certificate.ai_analysis.complete` / `.fail`, com `actorType=worker`,
   `actorLabel=worker-ia` e só os campos de decisão em `changes` (nunca `aiFeedback`
   nem `aiRaw`). `seq`, `prevHash`, `hash` e `occurredAt` são preenchidos pelo trigger
   do banco — o worker não calcula hash. A tabela é só de inserção: não faça
   `UPDATE`/`DELETE` nela.

A ferramenta temporária de avaliação também publica `{evaluation_id}` na fila
`avaliacao-ia` quando `AI_EMAIL_EVALUATION_ENABLED=true` fora de produção. Essa
fila analisa anexos armazenados em `AiEvaluationReview` pelo mesmo Gemini e pelas
mesmas regras, sem criar nem alterar certificados oficiais.

Heartbeat: `src/heartbeat.py` grava `worker-ia:heartbeat` no Redis (expira em 30 s, lido
em Configurações → Status) e toca `/tmp/alive` a cada 10 s (healthcheck do Docker).
Logs: uma linha JSON por evento (`src/logging_setup.py`, com `jobId` durante o job).

## Contrato com o banco (schema do Prisma em `../prisma/schema.prisma`)

| Coluna | Tipo | O que o worker grava |
|---|---|---|
| `aiStatus` | enum `QUEUED/PROCESSING/COMPLETED/FAILED` | estado da análise |
| `aiDecision` | enum `Status` **NOT NULL** | `APPROVED/REJECTED/PENDING` (nunca NULL) |
| `aiSuggestedTitle` | text? | título curto da atividade |
| `aiSuggestedHours` | **int**? | horas já com tetos aplicados (arredonda para baixo) |
| `aiSuggestedHourType` | enum `ComplementarHourType`? | tipo de hora sugerido (NULL em extensão); o painel pré-seleciona |
| `aiFeedback` | **text**? | motivos em texto `- ...` por linha (vira justificativa ao aluno se rejeitar). Nunca lista/dict |
| `aiRaw` | jsonb? | resultado completo do modelo + `suggested_hours`, `hour_notes`, `model_used` |

Em produção o worker conecta como `horas_app` (papel sem DDL; em `AuditLog` só
`SELECT`/`INSERT`). Também grava em `AuditLog` (veja o passo 6 do fluxo).

O worker **não** escreve `status`, `hours`, `title` nem `complementarHourType` — são do admin.

## Regras de negócio (fonte: PDFs das INs 01/2024, 03/2024 e 04/2025 do CCOMP)

- IN 01/2024 — Atividades Complementares (270h, rol taxativo do Anexo I).
- IN 03/2024 — Extensão: certificado com nome, total de horas, relatório das atividades,
  assinatura eletrônica verificável; horas = as do certificado.
- IN 04/2025 — Estágio: conta como complementar `ESTAGIO_NAO_OBRIGATORIO_TRAINEE`.

Onde cada coisa vive:
- **Tabela do Anexo I** (códigos, horas por unidade, tetos): `src/rules.py` `HOUR_RULES`
  guarda os valores **padrão**. Códigos e padrões **precisam** bater com o enum
  `ComplementarHourType` e com `../lib/constants/complementar-hour-types.ts`
  (`COMPLEMENTAR_HOUR_TYPE_CAPS` e `COMPLEMENTAR_HOUR_TYPE_COUNTING`) —
  `tests/test_rules.py` verifica isso. Mudou um lado, mude o outro.
- **Valores em vigor**: o admin pode alterar limites, horas por unidade e máximo por
  certificado em Configurações → Horas (tabela `SystemSetting`, chave `hours`). A cada
  job, `Database.get_hour_settings()` lê esse JSON e `merge_hour_rules()` aplica sobre
  os padrões. Isso vale tanto para o cálculo quanto para a tabela enviada ao Gemini.
  Campo inválido mantém o padrão; erro na leitura usa só os padrões.
- **Regras textuais / instruções ao modelo**: `regras_instituicao.txt`.
- O modelo só **extrai** (`hours_on_document`, `units`, tipo); a aritmética de tetos é
  sempre em Python. Não mova essa lógica para o prompt.

## Gemini

- SDK `google-genai`. Padrão: `gemini-3.8-flash`, fallback `gemini-3.6-flash`
  (configuráveis por env; veja `../.env.example`). `gemini-2.x` está descontinuado.
- Modelos Gemini 3+: não defina `temperature` baixa (use o padrão);
  controle custo com `GEMINI_THINKING_LEVEL`. `max_output_tokens` inclui tokens de
  raciocínio — valores baixos truncam o JSON.
- Conteúdo do documento é dado não confiável (prompt injection): só o bloco
  "Contexto do envio" é confiável. Mantenha essa separação no prompt.

## Fases 2 e 3 — DESATIVADAS

Treino/fine-tuning com dados do sistema ainda não está definido e **não deve ser
implementado** agora. O código está comentado (não apague):
`src/database.py` (bloco "Fases 2 e 3"), `src/gemini_service.py`
(`validate_certificate_with_tuned_model`), `src/main.py` (bloco "Fase 3"),
`src/config.py`, `src/orchestrator.py`, `scripts/*.py`.
Passo a passo para reativar: topo de `ARQUITETURA_3_FASES.md`.

## Convenções

- Código, logs e mensagens em português; mensagens em `reasons`/`aiFeedback` são lidas
  pelo aluno — mantenha-as claras e educadas.
- psycopg2 síncrono embrulhado em `asyncio.to_thread`; use sempre `Database._connect()`
  (fecha a conexão).
- Não logue a linha inteira do certificado nem `raw_text` (dados pessoais).
- Configuração: um único `.env` na raiz do monorepo (o `load_dotenv()` sobe as pastas
  até achá-lo). Ele contém segredos e não é versionado; documente variáveis novas em
  `../.env.example` e, se o container precisar delas, no serviço `worker` de
  `../docker-compose.yml` (o worker recebe só variáveis listadas explicitamente).
- A `DATABASE_URL` pode ter parâmetros do Prisma (`?schema=public`);
  `config.libpq_url` os remove antes de passar ao psycopg2.
- Testes não podem depender de rede/banco: use fakes como em `tests/test_pipeline.py`.
