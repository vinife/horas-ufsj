# Arquitetura de Processamento de Certificados - 3 Fases

> **Status (2026-11-16):** apenas a **Fase 1** está ativa. As Fases 2 (dataset de
> treino) e 3 (modelo fine-tunado) ainda não estão definidas e o código delas está
> **comentado** em `src/database.py`, `src/gemini_service.py`, `src/main.py`,
> `src/config.py`, `src/orchestrator.py` e `scripts/`. Os comandos das seções das
> Fases 2 e 3 abaixo **não funcionam** até a reativação.
>
> ### Reativando as Fases 2 e 3
> 1. Descomente o bloco "Fases 2 e 3" em `src/database.py` (e os imports `csv`/`json`).
> 2. Descomente `validate_certificate_with_tuned_model` em `src/gemini_service.py`.
> 3. Descomente o bloco "Fase 3" em `CertificateProcessor._process` (`src/main.py`).
> 4. Remova o guard `SystemExit` e descomente `scripts/*.py` / `src/orchestrator.py`,
>    revisando as chamadas de tuning na documentação atual do provedor
>    (o fluxo de tuning da Gemini API/Vertex AI muda com frequência).
> 5. Os rótulos de treino devem vir da revisão humana (`status`, `title`, `hours`,
>    `complementarHourType`) e o texto de `aiRaw->>'raw_text'`.

## Visão Geral

Este microserviço Python implementa um sistema de validação de certificados com aprendizado progressivo através de 3 fases:

1. **Fase 1**: Coleta de dados com modelo de imagem
2. **Fase 2**: Treinamento de modelo especializado
3. **Fase 3**: Validação refinada com modelo fine-tunado

---

## Fase 1: Operação com Modelo de Imagem (Coleta de Dados)

### Objetivo

Coletar pares de dados de treinamento: texto bruto da imagem + validação humana

### Fluxo

```
[Certificado (Imagem)]
        ↓
[Gemini Vision: Extração de raw_text]
        ↓
[Validação inicial com regras UFSJ]
        ↓
[Admin humano abre painel e ajusta/corrige]
        ↓
[BD armazena: raw_text + title/hours validados]
```

### Métodos Principais

- `extract_raw_text_from_image()`: Extrai apenas o texto visível
- `validate_certificate_image()`: Valida usando regras da UFSJ
- `Database.count_validated_certificates()`: Conta dados coletados

### Exemplo de Resposta

```json
{
  "valid": true,
  "category": "complementar",
  "confidence": 0.95,
  "reasons": ["Texto legível", "Estrutura válida"],
  "raw_text": "Certificado de Conclusão de Curso...",
  "title": "Curso: Python para Ciência de Dados",
  "hours": 40
}
```

### Dados Armazenados no BD

```sql
Certificate {
  id: string
  fileId: string            -- Google Drive
  extractedText: string     -- Texto pre-extraído
  aiStatus: "VERIFIED"|"REJECTED"|...
  aiSuggestedTitle: string  -- Sugestão do modelo
  aiSuggestedHours: number  -- Horas sugeridas
  aiFeedback: JSON          -- Contém raw_text + resultados
}
```

---

## Fase 2: Treinamento (~500-1000 certificados)

### Objetivo

Acumular dados de treino e preparar para fine-tuning

### Pré-requisitos

- ~500-1000 certificados validados na Fase 1
- Acesso ao Google AI Studio
- API key do Gemini

### Exportar Dataset

#### Formato JSONL (Recomendado para fine-tuning)

```bash
python scripts/export_training_dataset.py \
  --format jsonl \
  --output dataset_training.jsonl \
  --limit 1000
```

**Exemplo de saída JSONL:**

```json
{"input": "Certificado de Conclusão de Extensão...", "expected_output": {"title": "Projeto XYZ", "hours": 60, "category": "extensao"}}
{"input": "Certificado de Participação em Palestra...", "expected_output": {"title": "Palestra de AI", "hours": 4, "category": "complementar"}}
```

#### Formato CSV (Para análise exploratória)

```bash
python scripts/export_training_dataset.py \
  --format csv \
  --output dataset_training.csv
```

### Treinar Modelo no Google AI Studio

1. Acesse: https://aistudio.google.com/
2. Selecione "Create Tuned Model"
3. Base model: `gemini-3.8-flash`
4. Upload arquivo `dataset_training.jsonl`
5. Configure parâmetros:
   - Epochs: 3-5
   - Batch size: 4-8
   - Learning rate: 0.1
6. Aguarde conclusão (tipicamente 30-60 minutos)
7. Anote o nome do modelo: `tunedModels/gemini-ufsj-texto-v1`

### Verificar Progresso da Fase 2

```bash
# Contar certificados validados
python -c "
import asyncio
from src.config import Config
from src.database import Database

async def main():
    config = Config()
    db = Database(config.prisma_db_url)
    await db.connect()
    count = await db.count_validated_certificates()
    print(f'Certificados validados: {count}')
    await db.disconnect()

asyncio.run(main())
"
```

---

## Fase 3: Ativação do Modelo Fine-Tunado

### Objetivo

Usar modelo especializado para segunda camada de validação ultra-precisa

### Fluxo (Com Modelo Tunado Ativo)

```
[Certificado (Imagem)]
        ↓
[Gemini Vision: Extração raw_text]
        ↓
[Validação com regras UFSJ (Modelo padrão)]
        ↓
[SEGUNDA CAMADA: Modelo tunado refina resultado]
        ↓
[Admin vê resultado refinado + mais preciso]
```

### Ativar Modelo Tunado

```bash
# Verificar status atual
python scripts/manage_tuned_model.py status

# Ativar modelo tunado
python scripts/manage_tuned_model.py activate \
  --model-name tunedModels/gemini-ufsj-texto-v1

# Desativar modelo tunado
python scripts/manage_tuned_model.py deactivate
```

### Configurar via .env

```bash
# .env
USE_TUNED_MODEL=true
GEMINI_TUNED_TEXT_MODEL=tunedModels/gemini-ufsj-texto-v1
GEMINI_VISION_MODEL=gemini-3.8-flash
GEMINI_TEXT_MODEL=gemini-3.8-flash
```

### Métodos Implementados

- `validate_certificate_with_tuned_model()`: Usa modelo especializado
- Resultado inclui `tuned_model_used: true`
- Segunda camada automática antes de exibir ao admin

---

## Arquitetura Completa

```
┌─────────────────────────────────────────────────────────────┐
│                    MICROSERVIÇO PYTHON                      │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │              FASE 1: Coleta de Dados                 │  │
│  │                                                      │  │
│  │  1. Extrair raw_text da imagem                      │  │
│  │  2. Validar com regras UFSJ                         │  │
│  │  3. Admin corrige no painel                         │  │
│  │  4. Armazenar: raw_text + validação humana          │  │
│  │                                                      │  │
│  │  📊 Resultado: ~500-1000 pares treinamento          │  │
│  └──────────────────────────────────────────────────────┘  │
│                           ↓                                 │
│  ┌──────────────────────────────────────────────────────┐  │
│  │         FASE 2: Exportação e Fine-Tuning            │  │
│  │                                                      │  │
│  │  1. Exportar dataset (JSONL ou CSV)                 │  │
│  │  2. Upload no Google AI Studio                      │  │
│  │  3. Treinar modelo especializado                    │  │
│  │  4. Resultado: tunedModels/gemini-ufsj-texto-v1     │  │
│  │                                                      │  │
│  │  ⏱️  Tempo: 30-60 min                                │  │
│  └──────────────────────────────────────────────────────┘  │
│                           ↓                                 │
│  ┌──────────────────────────────────────────────────────┐  │
│  │      FASE 3: Segunda Camada de Validação            │  │
│  │                                                      │  │
│  │  1. Modelo Vision: extrai raw_text                  │  │
│  │  2. Validação inicial: regras UFSJ                  │  │
│  │  3. Modelo Tunado: refina resultado                 │  │
│  │  4. Admin vê resultado super preciso                │  │
│  │                                                      │  │
│  │  🎯 Precisão máxima antes de exibir                 │  │
│  └──────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

---

## Estrutura de Arquivos

```
worker-ia/
├── src/
│   ├── config.py              -- Configuração (Fase 3: tuned_model)
│   ├── database.py            -- BD + exportação (Fase 2)
│   ├── gemini_service.py      -- Gemini + modelos (Fases 1-3)
│   ├── drive_service.py       -- Google Drive
│   └── main.py                -- Worker Redis + fluxo (Fases 1-3)
│
├── scripts/
│   ├── export_training_dataset.py    -- Fase 2: Exportar dados
│   └── manage_tuned_model.py         -- Fase 3: Gerenciar modelo
│
└── regras_instituicao.txt     -- Regras da UFSJ
```

---

## Variáveis de Ambiente

### Gemini API

```bash
GEMINI_API_KEY=...
GEMINI_VISION_MODEL=gemini-3.8-flash
GEMINI_TEXT_MODEL=gemini-3.8-flash
```

### Fase 3: Modelo Tunado

```bash
USE_TUNED_MODEL=false              # Mudar para true quando modelo pronto
GEMINI_TUNED_TEXT_MODEL=           # tunedModels/gemini-ufsj-texto-v1
```

### Banco de Dados

```bash
DATABASE_URL=postgresql://...
```

### Redis

```bash
REDIS_URL=redis://localhost:6379
QUEUE_NAME=ai-classification
```

---

## Exemplos de Uso

### Exemplo 1: Executar Worker (Fase 1)

```bash
python -m src.main
```

### Exemplo 2: Contar Dados Coletados (Fase 2)

```bash
python scripts/export_training_dataset.py status
```

### Exemplo 3: Exportar Dataset (Fase 2)

```bash
python scripts/export_training_dataset.py \
  --format jsonl \
  --output dataset.jsonl \
  --limit 1000
```

### Exemplo 4: Ativar Modelo Tunado (Fase 3)

```bash
python scripts/manage_tuned_model.py activate \
  --model-name tunedModels/gemini-ufsj-texto-v1
```

---

## Fluxo de Produção Recomendado

### Semana 1-2: Fase 1

- [ ] Coletar ~100-200 certificados
- [ ] Admin validar e corrigir
- [ ] Verificar qualidade dos dados

### Semana 3-8: Fase 1 (Continuação)

- [ ] Coletar até ~500-1000 certificados
- [ ] Monitorar patterns
- [ ] Garantir diversidade de categorias

### Semana 9: Fase 2

- [ ] Executar exportação
- [ ] Upload no Google AI Studio
- [ ] Iniciar fine-tuning

### Semana 10: Fase 3

- [ ] Validar modelo tunado
- [ ] Ativar em produção
- [ ] Monitorar precisão

---

## Monitoramento

### Logs do Worker

```bash
tail -f /var/log/worker-ia.log
```

### Verificar Status da Fila

```python
from bullmq import Queue
from src.config import Config

config = Config()
queue = Queue("ai-classification", {"url": config.redis_url})
```

### Dashboard de Certificados

- Acesse painel Next.js
- Visualize: raw_text → sugestões → validações humanas

---

## Troubleshooting

### "Modelo tunado não encontrado"

- Verifique se o modelo foi criado no Google AI Studio
- Confirme o nome exato: `tunedModels/gemini-ufsj-texto-...`
- Certifique-se que `USE_TUNED_MODEL=true`

### "Poucos dados de treinamento"

- Fase 2 requer ~500+ certificados
- Continue coletando dados na Fase 1

### "Qualidade ruim de raw_text"

- Verifique qualidade das imagens
- Ajuste prompt em `extract_raw_text_from_image()`
- Considere pré-processamento de imagem

---

## Referências

- [Google AI Studio](https://aistudio.google.com/)
- [Gemini API Docs](https://ai.google.dev/docs)
- [Fine-tuning Guide](https://ai.google.dev/docs/tuning)

---

**Mantido por:** Equipe IA UFSJ  
**Última atualização:** 2026-06-17
