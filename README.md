This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server (Bun is the runtime and package manager):

```bash
bun install
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Avaliação temporária da IA por e-mail

`APP_ENV=development` junto de `AI_EMAIL_EVALUATION_ENABLED=true` habilita a tela **Avaliar respostas da IA** na aba Complementar, inclusive quando a VM executa a imagem de produção do Next.js. Mantenha `NODE_ENV=production`; `APP_ENV` é lido em runtime. O admin conecta a caixa que usa para tratar os pedidos pelo Google OAuth; pode ser uma conta Gmail pessoal, mesmo que não termine em `@ufsj.edu.br`. O acesso pede somente `gmail.readonly`. A importação lê até 50 mensagens recentes de `@aluno.ufsj.edu.br` e mensagens enviadas pela própria conta conectada. Cada anexo compatível gera uma amostra temporária no banco, sem criar pedido oficial, e é enviado à fila `avaliacao-ia`. Regras editáveis classificam pedidos e respostas humanas; mensagens sem correspondência ficam para revisão manual. O worker usa o mesmo Gemini, as regras de horas e o limite de confiança do fluxo normal. A tela permite comparar e corrigir manualmente o parecer. Só administradores aprovados com permissão de horas complementares e login Google/institucional podem usar a ferramenta; sessões de demonstração não têm acesso.

Habilite a Gmail API no projeto Google Cloud, cadastre `${AUTH_URL}/api/admin/ai-evaluation/callback` como URI de redirecionamento e inclua a conta Gmail de teste no consentimento OAuth. Configure `SETTINGS_ENCRYPTION_KEY` para cifrar o token renovável no Redis. Para usar na VM de desenvolvimento, defina `APP_ENV=development` e `AI_EMAIL_EVALUATION_ENABLED=true` no `.env`, e mantenha `DEMO_LOGIN=false` se não quiser os botões de demonstração. O Compose passa `APP_ENV` ao `web` e ao `worker`. A remoção permanece concentrada na rota, componente, ações, serviço, rotas OAuth, fila/worker e tabela `AiEvaluationReview`; a migration aplicada deve ser removida por uma nova migration, não apagando o histórico.

## Docker (produção)

Runtime e gerenciador de pacotes: **Bun** (instalação, build e execução; as imagens não
têm Node). O monorepo tem quatro imagens próprias: app Next.js, mail-worker e backup
(mesmo `Dockerfile`, targets `runner`, `mail-worker` e `backup`) e o worker de IA
(`worker-ia/Dockerfile`). O `docker-compose.yml` sobe tudo:

| Serviço | Função | Portas publicadas |
|---|---|---|
| `caddy` | proxy reverso com HTTPS automático (Let's Encrypt) | **80, 443, 443/udp** |
| `web` | app Next.js (porta 3000 só na rede interna) | — |
| `postgres` | banco | — |
| `redis` | filas BullMQ (`certificados`, `avaliacao-ia` temporária, `send-mail`, `scheduled-emails`, `mail-inbox`, `settings-test-mail`, `db-backup`) | — |
| `migrate` | `prisma migrate deploy` + papel `horas_app` (`scripts/db-provision.ts`) e termina | — |
| `worker` | worker de IA | — |
| `mail-worker` | todo o tráfego de e-mail: envio SMTP, e-mails agendados e leitura IMAP | — |
| `backup` | backup diário do Postgres e purga da auditoria por retenção | — |
| `restore` | restauração de backup, só sob demanda (`--profile tools`) | — |
| `mailpit` | SMTP falso para testes (só com `--profile dev`, em 127.0.0.1) | 127.0.0.1:1025, 127.0.0.1:8025 |

**Só o `caddy` publica portas.** A API admin do Caddy (2019) fica dentro do container.

```bash
cp .env.example .env        # preencha: POSTGRES_PASSWORD, APP_DB_PASSWORD, APP_DOMAIN,
                            # ACME_EMAIL, BACKUP_ENCRYPTION_KEY, GEMINI_API_KEY…
mkdir -p backups && sudo chown 1001:1001 backups && sudo chmod 700 backups
docker compose up -d --build
docker compose ps           # todos devem ficar "healthy"
```

Atualizar após um `git pull`: `docker compose up -d --build` (o `migrate` roda de novo,
aplica só as migrations pendentes e reaplica as permissões do `horas_app`).

### HTTPS (Caddy)

- Configuração em `deploy/Caddyfile`. O certificado é emitido e renovado sozinho para
  `APP_DOMAIN`; precisa do DNS apontando para o servidor e das portas **80 e 443
  abertas para a internet** (a 80 é usada na validação do Let's Encrypt).
- Os certificados ficam no volume `caddy_data` — não apague (o Let's Encrypt limita
  emissões repetidas).
- `AUTH_URL` precisa ser `https://<APP_DOMAIN>`; atualize também os redirect URIs
  do Google OAuth e o serviço cadastrado no CAS.
- Cabeçalhos enviados: HSTS, `X-Content-Type-Options`, `Referrer-Policy` e
  `X-Frame-Options: SAMEORIGIN`. Limite de envio: 30 MB por requisição.
- Teste local sem domínio: `APP_DOMAIN=localhost` (certificado da CA interna do Caddy;
  use `curl -k`).

## Operação

### Saúde dos serviços

- `docker compose ps` mostra a coluna *health* de cada container:
  - `web`: `GET /api/health` (banco e Redis, timeout de 2 s cada, resultado em cache por 5 s);
  - `mail-worker`, `worker` e `backup`: o processo toca `/tmp/alive` a cada 10 s
    (parado há mais de 1 minuto = *unhealthy*);
  - `caddy`, `postgres` e `redis`: checagens próprias.
- **Configurações → Status** (admin com permissão de usuários) mostra banco, Redis,
  worker de IA, mail-worker e backup (heartbeat no Redis, expira em 30 s), o último
  backup e as filas, com "Reprocessar falhas" e "Fazer backup agora".
- `/api/health` responde `{"status":"ok","checks":{"database":"ok","redis":"ok"}}`
  (ou 503 com `"fail"`), sem versões nem mensagens de erro. **De fora do servidor ele
  devolve 404**: o Caddy só deixa passar redes privadas (inclusive a rede interna da
  UFSJ) ou requisições com o header `X-Health-Token`, que a rota compara com
  `HEALTH_TOKEN` (vazio = acesso externo desligado). Para um monitor externo (ex.:
  Zabbix do NTInf):

  ```bash
  curl -H "X-Health-Token: $HEALTH_TOKEN" https://$APP_DOMAIN/api/health
  ```
- Nenhum container tem acesso ao `docker.sock`.

### Logs

Todos os serviços escrevem **uma linha JSON por evento** no stdout (`level`, `time`,
`service`, `scope`, `msg` e, quando houver, `requestId`/`jobId`). Senhas, tokens e
chaves são redigidos. Rotação do Docker: 5 arquivos de 10 MB por serviço.

```bash
docker compose logs -f web            # ou caddy, mail-worker, worker, backup…
docker compose logs --since 1h web | grep '"level":"error"'
```

O `requestId` vem do Caddy (header `X-Request-Id`), volta na resposta e é gravado na
auditoria — use-o para cruzar um evento da auditoria com o log.

Log operacional ≠ auditoria: o log serve para depurar e é rotacionado; a **auditoria**
(abaixo) é o registro de negócio, imutável, no banco.

### Banco: papéis

- `POSTGRES_USER` (dono): só o `migrate` e o `restore` usam.
- `horas_app` (`APP_DB_USER`/`APP_DB_PASSWORD`): web e workers. Não é superusuário
  nem dono de nada, então não altera tabelas nem desliga triggers; na auditoria só lê e
  insere. Criado e atualizado a cada deploy por `scripts/db-provision.ts`.
- Em dev (`bun dev`) pode continuar usando o dono no `DATABASE_URL`.

## Backup e restauração

O serviço `backup` faz, todo dia às 03:00 (`BACKUP_CRON`, fuso de Brasília):

1. `pg_dump -Fc` do banco e conferência com `pg_restore --list`;
2. criptografia AES-256-GCM com `BACKUP_ENCRYPTION_KEY` →
   `./backups/horas-AAAAMMDDTHHMMSSZ.dump.enc` (modo 600);
3. retenção: 7 diários, 4 semanais e 6 mensais (`BACKUP_KEEP_*`);
4. cópia no Shared Drive (`BACKUP_DRIVE_FOLDER_ID`, pela conta de serviço do sistema),
   com a mesma retenção. **Só arquivo criptografado sai do servidor.**

O resultado aparece em Configurações → Status (com "Atrasado" se passar de 26 h sem
backup) e na auditoria (`backup.run`). Os arquivos dos alunos já ficam no Google
Drive; o backup é só do banco.

> **Guarde a `BACKUP_ENCRYPTION_KEY` fora do servidor** (cofre de senhas). Sem ela,
> nenhum backup criptografado pode ser restaurado. Ela é diferente da
> `SETTINGS_ENCRYPTION_KEY`.

Backup manual: botão "Fazer backup agora" (Configurações → Status).

### Restaurar

Primeiro, **confira num banco à parte** (o principal não é tocado):

```bash
ls backups/                                                   # escolha o arquivo
docker compose run --rm restore horas-20261126T060000Z.dump.enc                 # só confere
docker compose run --rm restore horas-20261126T060000Z.dump.enc --target-db horas_conferencia --yes
docker compose exec postgres psql -U "$POSTGRES_USER" -d horas_conferencia -c 'select count(*) from "User"'
docker compose exec postgres psql -U "$POSTGRES_USER" -d postgres -c 'drop database horas_conferencia'
```

Para substituir o banco principal (apaga os dados atuais):

```bash
docker compose stop web worker mail-worker backup
docker compose run --rm -e RESTORE_OPERATOR="Nome de quem restaurou" restore horas-20261126T060000Z.dump.enc --yes
docker compose up -d
docker compose run --rm migrate   # aplica migrations mais novas que o backup, se houver
```

A restauração é tudo-ou-nada (`--single-transaction`), recria as tabelas, reaplica as
permissões do `horas_app` e registra `backup.restore` na auditoria. Um backup que só
está no Drive: baixe o arquivo `.enc` para `./backups` e siga os mesmos passos.

## Auditoria

### O que é (e o que não é)

- **Auditoria** = registro de negócio, no banco (`AuditLog`), **imutável** e
  consultável na tela: quem fez o quê, em qual registro, quando, de onde, e o antes →
  depois dos campos alterados.
- **Log operacional** = saída JSON dos containers, para depuração; é rotacionado e
  nunca substitui a auditoria.

### O que é registrado

| Ação | Quando |
|---|---|
| `auth.login.success` / `auth.login.failure` / `auth.logout` | entrada (Google ou CAS), recusa (domínio externo, conta pendente/bloqueada, erro do provedor) e saída |
| `user.create`, `user.access.update`, `user.permission.update` | conta criada no primeiro login; acesso (aprovar/bloquear, perfil) e permissões |
| `certificate.create` / `.delete` / `.review` | envio, exclusão e avaliação de certificado complementar (horas, tipo, motivo da recusa) |
| `certificate.ai_analysis.complete` / `.fail` | pré-análise do worker-ia (só os campos de decisão) |
| `extension.project.*`, `extension.certificate.*` | envio, reenvio e avaliação de projetos e certificados de extensão |
| `internship.*` | estágio: termo, aditivos, documentos, avaliação, horas e finalização |
| `settings.<seção>.update` | qualquer alteração em Configurações (segredos só como `[REDACTED]`) |
| `mail.send.failed`, `mail.inbound.processed` | falha definitiva de envio; e-mail recebido processado (ids, remetente e assunto) |
| `backup.run`, `backup.restore` | cada backup (com tamanho, hash e situação do Drive) e cada restauração |
| `access.denied` | chamada a uma ação protegida sem sessão ou sem a permissão |
| `audit.export`, `audit.verify`, `audit.purge` | exportação CSV, verificação de integridade e purga por retenção |

Cada registro tem: data (UTC no banco; exibida em America/Sao_Paulo), autor (tipo,
id e nome/e-mail no momento), ação, tipo e id do registro, alterações, detalhes,
resultado (`success`/`denied`/`error`), IP, navegador, `requestId` e o hash da cadeia.

### Como consultar

- Permissão **Auditoria** (`canViewAuditLog`), concedida no diálogo do usuário (aba
  Usuários). Quem a tem vê o ícone de histórico no cabeçalho do painel.
- `/admin/auditoria`: filtros por período, pessoa, ação, tipo e id do registro e
  resultado; detalhe com antes → depois; "Exportar CSV" (com os filtros da tela; a
  exportação também é auditada).
- Nos diálogos de usuário, certificado, projeto de extensão e estágio há o painel
  **Histórico** daquele registro.
- Somente leitura: não há como editar ou apagar registros pela interface.

### Imutabilidade e integridade

- Triggers no Postgres bloqueiam `UPDATE`, `DELETE` e `TRUNCATE` em `AuditLog` — para
  o papel da aplicação **e** para o dono. A única exclusão possível é a purga por
  retenção (`audit_purge()`), que antes registra um evento `audit.purge`.
- **Cadeia de hash**: cada registro guarda `prevHash` (hash do anterior) e
  `hash = sha256(prevHash || "|" || canônico)`, calculados **pelo banco** no `INSERT`
  (função `audit_row_hash`, migration `20261126180000_audit_log`). O primeiro registro
  tem `prevHash` = 64 zeros. Formato canônico: `jsonb_build_object` de todas as colunas,
  exceto `prevHash` e `hash`, convertido para texto (ordem de chaves determinística do
  `jsonb`), com `occurredAt` em UTC no formato `AAAA-MM-DDTHH:MM:SS.mmmZ`. As inserções
  são serializadas (`pg_advisory_xact_lock`), então a cadeia nunca bifurca. O app e o
  worker-ia só fazem `INSERT`: `seq`, `prevHash`, `hash` e `occurredAt` enviados pelo
  cliente são ignorados.
- **Verificar**: botão "Verificar integridade" em `/admin/auditoria`, ou

  ```bash
  bun run audit:verify                                                    # dev
  docker compose exec backup bun --conditions=react-server dist/scripts/audit-verify.js
  ```

  A verificação recalcula cada hash, confere o encadeamento e a sequência, e aponta o
  **primeiro registro inconsistente** (sai com código 1). Quem tem o superusuário do
  banco ainda conseguiria reescrever a cadeia inteira; por isso o serviço `backup`
  registra diariamente no log o último `seq`/`hash` ("Âncora da auditoria"), e os
  backups guardam cópias antigas da cadeia para comparação.

### Retenção e LGPD

- Prazo padrão: **5 anos (1825 dias)**, ajustável em Configurações → Auditoria (0 =
  nunca apagar). A purga roda todo dia às 04:30 no serviço `backup`.
- Dados pessoais guardados e por quê:
  - nome/e-mail e id de quem agiu (`actorLabel`/`actorId`): responsabilização;
  - IP e navegador: rastrear acessos indevidos;
  - ids dos registros e os campos alterados (antes → depois), inclusive o motivo da
    recusa: comprovar decisões sobre as horas do aluno;
  - remetente e assunto de e-mails recebidos; destinatário de e-mails que falharam
    aparece mascarado (`a***@ufsj.edu.br`).
- **Não** são guardados: senhas, tokens e chaves (sempre `[REDACTED]`), corpo de
  e-mails, anexos, conteúdo dos certificados ou o texto da pré-análise da IA. Textos
  longos são cortados em 500 caracteres. E-mails de fora da UFSJ que tentam entrar
  aparecem só pelo domínio.

### Para quem desenvolve

- Toda mutação de negócio chama `audit(tx, evento)` de `lib/audit/audit.ts` **dentro
  da mesma transação** (`db.$transaction(async (tx) => …)`); em `$transaction([...])`
  use `auditOperation(db, evento)` na lista. Eventos sem alteração de dados (login,
  acesso negado) usam `auditStandalone`.
- Ações no formato `dominio.entidade.verbo` (minúsculas, inglês). O texto exibido fica
  em `lib/audit/labels.ts`.
- `changes` com `diffChanges(antes, depois, { fields })` (`lib/audit/diff.ts`), que
  redige segredos e corta textos longos.
- Testes com Postgres real: `TEST_DATABASE_URL=postgresql://<dono>:<senha>@localhost:5432/postgres bun run test:db`.

## Modo demonstração (avaliação)

Para quem vai avaliar o sistema sem conta UFSJ/Google aprovada (ex.: uma VM para os
professores):

- **Ligar:** `DEMO_LOGIN=true` no `.env` e `docker compose up -d web`. A tela de login
  passa a ter **Entrar como aluno** e **Entrar como administrador** (todas as
  permissões), e todas as páginas mostram a faixa "Modo demonstração".
- **Contas:** fixas e compartilhadas (`demo.aluno@demo.invalid` e
  `demo.admin@demo.invalid`; `.invalid` nunca recebe e-mail). São criadas no primeiro
  clique e restauradas (aprovadas, com permissões) a cada login. O que um avaliador
  envia ou avalia, os outros veem.
- **Dados de exemplo** (opcional, só em banco novo — o seed apaga dados por padrão):
  `docker compose run --rm migrate bunx --bun prisma db seed`.
- **Desligar (deploy real):** remova `DEMO_LOGIN` do `.env` (ou `false`) e
  `docker compose up -d web`. Os botões somem, a action responde 404 e a faixa some.
  Nada no código precisa mudar. Se as contas demo tiverem sido criadas nesse banco,
  recuse-as em Usuários.

## Desenvolvimento local

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
bun dev                                       # app
cd worker-ia && uv run python -m src.main     # worker de IA (opcional)
bun run mail-worker                           # e-mails (opcional; ver abaixo)
bun run backup-worker                         # backup (precisa de pg_dump 16 no PATH)
```

Verificações: `bunx tsc --noEmit`, `bun lint`, `bun test`, `bun run test:db` (Postgres
real), `bun run build`, `bun run build:workers` e `cd worker-ia && uv run pytest`.

## E-mail (mail-worker)

Todo o tráfego de e-mail passa por um processo próprio, o `mail-worker`
(`workers/mail-worker.ts`). Ele não tem API HTTP: fala só com o Redis, o Postgres, o
Google Drive e o servidor de e-mail. O Next **nunca** fala SMTP; ele só chama
`enqueueMail(...)` (`lib/email/queue.ts`).

```
            enqueueMail()                         SMTP (Nodemailer)
  Next.js ───────────────► Redis [send-mail] ───► mail-worker ───────────► servidor SMTP
                                                    │  ▲
                           Redis [scheduled-emails] ┘  │ cron: resumo dos admins e
                                                       │ lembretes de estágio
            caixas IMAP (por modalidade) ─── leitura a cada IMAP_POLL_INTERVAL_MS ──► mail-worker
                                                                              │
                         anexos → Google Drive + Certificate (source=EMAIL)   │
                                                                              ▼
                                   Redis [certificados] ──► worker-ia (Gemini) ──► Postgres
```

**Envio.** A fila `send-mail` tem 5 tentativas com backoff exponencial (10 s, 20 s…).
Falhas definitivas aparecem no log do `mail-worker`.

**Leitura.** Cada aba administrativa de Complementar, Extensão e Estágio tem um botão para solicitar a leitura manual da respectiva caixa. A leitura automática periódica também permanece ativa. As regras são configuradas na própria aba e avaliam remetente, destinatário, assunto, corpo e anexos; a primeira regra correspondente decide a ação. E-mails sem regra, com aluno desconhecido ou sem dados suficientes ficam em revisão manual.

Para cada e-mail recebido:

1. Registra o e-mail em `InboundEmail` (Message-ID + UID + caixa + modalidade +
   status). Um e-mail já registrado não é importado de novo.
2. A ação classificada usa os serviços oficiais existentes: Complementar cria
   certificados, Extensão cria projeto ou associa certificado a um projeto ativo,
   e Estágio cria inscrição, aditivo ou documento. Anexos são validados e enviados
   ao Google Drive como nos formulários do sistema; certificados seguem para a IA.
3. O `From` de um e-mail pode ser forjado. Por isso o remetente só é aceito se o
   servidor que **recebeu** o e-mail registrou DMARC pass (ou DKIM pass alinhado ao
   domínio do remetente) no cabeçalho `Authentication-Results`
   (`IMAP_REQUIRE_SENDER_AUTH`, `IMAP_AUTHSERV_ID`).
4. Remetente não autenticado ou limite de horas atingido é registrado com o motivo.
   Casos que precisam de decisão humana ficam como `NEEDS_REVIEW` na aba da modalidade.
5. O e-mail só é marcado como lido **depois** que a IA recebeu os jobs. Um erro
   temporário deixa o registro como `FAILED` e ele é tentado de novo nas próximas
   leituras (até 5 vezes). Erro em um e-mail não interrompe os outros.

A configuração é feita em **Configurações → E-mail** (veja a seção abaixo). As
variáveis `MAIL_*`, `SMTP_*`, `IMAP_*` e `GOOGLE_SA_*` do `.env` servem só de valor
inicial: na primeira subida, o `mail-worker` as copia para o banco. Trocar de servidor
não exige mudar código nem reiniciar: o worker aplica a configuração nova assim que
ela é salva. Se faltar algo (ex.: a senha), **só a parte afetada fica desativada**, com
o motivo no log e na aba Status. Os e-mails ficam na fila até o envio ser configurado,
e o processo nunca cai por configuração.

### Configurações do sistema (`/admin/configuracoes`)

Botão **Configurações** na aba Usuários. Só admins com a permissão de gerenciar
usuários têm acesso, e cada Server Action confere essa permissão de novo.

| Seção | O que muda |
|---|---|
| E-mail → Envio | Servidor SMTP, segurança, autenticação (usuário e senha, OAuth2, conta de serviço) e remetente. Tem **Testar conexão**. |
| E-mail → Caixas de entrada | Uma caixa IMAP por modalidade, identidade autorizada a iniciar importações manuais e verificação do remetente. Tem **Testar caixa**. |
| E-mail → Templates | Assunto, título e corpo de cada e-mail, com variáveis `{{nome}}` etc. e prévia. |
| Limites de horas | Totais de complementares e extensão e, por tipo do Anexo I, o limite total, as horas por unidade e o máximo por certificado. Também valem para o worker-ia. |
| Status | Serviços no ar (banco, Redis, worker de IA, mail-worker, backup), último backup e **Fazer backup agora**, última leitura e último erro por caixa, filas e **Reprocessar falhas**. |
| Auditoria | Prazo de retenção da trilha de auditoria (padrão 5 anos) e atalho para `/admin/auditoria`. |

Como funciona (`lib/settings/`):

- Cada seção é uma linha de `SystemSetting` (`key`, `value` JSON, `version`). Toda
  gravação incrementa `version`, registra `settings.<seção>.update` na auditoria
  (antes → depois; segredos só como `[REDACTED]`) e publica `settings:changed`
  no Redis. O mail-worker reaplica na hora e, como reserva, confere as versões a cada
  minuto.
- A leitura (`getSetting`) segue a ordem Redis (cache) → banco → `.env` → padrão, e o
  resultado é sempre validado com zod. Um valor inválido cai no padrão e gera aviso no
  log; nunca derruba o processo.
- **Segredos** (senhas, tokens, chave privada):
  - São gravados com AES-256-GCM usando `SETTINGS_ENCRYPTION_KEY`, que precisa ser a
    mesma no `web` e no `mail-worker`.
  - Nunca voltam ao navegador: a tela só sabe se existe um valor salvo. Campo em
    branco mantém o valor salvo.
  - Sem a chave, a tela não salva segredos e vale a senha do `.env`.
  - Se a chave mudar ou se perder, os segredos salvos são ignorados (aviso no log) e
    precisam ser digitados de novo.
- Duas pessoas editando a mesma seção: quem salvar por último recebe "Outra pessoa
  alterou esta configuração", sem sobrescrever a outra gravação.
- O **Testar conexão** usa os valores do formulário, ainda não salvos: eles vão
  criptografados pela fila `settings-test-mail`, e quem testa é o mail-worker, que
  devolve o resultado em até 20 s. Se o teste falhar, dá para "Salvar mesmo assim".

#### Como adicionar uma nova seção

1. Crie `lib/settings/definitions/<nome>.ts` exportando um `SettingDefinition` com:
   - `key` (ex.: `"estagio.prazos"`);
   - `label`;
   - `schema` (zod, com mensagens em português; vale no navegador e no servidor);
   - `defaults()`;
   - `secretFields` (caminhos com `.`; `[]` se não houver segredos);
   - opcionalmente, `envFallback(env)`.
2. Registre em `lib/settings/registry.ts`, nos tipos `SettingValues` e em `SETTINGS`.
3. Leia no servidor com `await getSetting("<key>")` (`lib/settings/server.ts`). Nunca
   leia `SystemSetting` direto.
4. Crie o formulário em `components/features/configuracoes/<nome>-form.tsx` com
   `useSettingForm("<key>")` e use `SecretField` para os segredos.
5. Adicione o item em `NAV` e em `SECTION_CONTENT` (`settings-shell.tsx`).
6. Se outro processo precisar reagir na hora, assine `settings:changed`, como faz o
   `workers/mail-worker.ts`. Se o worker-ia ler a chave, ajuste-o no mesmo commit.

### Testar localmente com Mailpit

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile dev up -d postgres redis mailpit
# .env (valor inicial): SMTP_HOST=localhost SMTP_PORT=1025 SMTP_AUTH=none SMTP_SECURE=false MAIL_FROM=...
# ou, depois, em Configurações → E-mail → Envio: segurança "Sem criptografia", sem autenticação
bun run test:smtp voce@exemplo.com            # verifica a conexão e envia um teste
bun run mail-worker                           # processa as filas
```

Os e-mails aparecem em http://localhost:8025 e nada é entregue de verdade. Com o
`mail-worker` em container, use `SMTP_HOST=mailpit`.

### Testar com Gmail (senha de app)

1. Na conta Google, ative a verificação em duas etapas e crie uma **senha de app**.
2. Em Configurações → E-mail (ou no `.env`, como valor inicial):
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_AUTH=login
   SMTP_USER=sua.conta@gmail.com
   SMTP_PASS=<senha de app, sem espaços>
   MAIL_FROM="Sistema de Horas UFSJ <sua.conta@gmail.com>"

   MAIL_ENABLED_INBOX=true
   IMAP_HOST=imap.gmail.com
   IMAP_PORT=993
   IMAP_SECURE=true
   # Opcional: ler só um marcador (ex.: crie um filtro que aplica "Complementares")
   # IMAP_MAILBOXES=[{"id":"complementar","modality":"COMPLEMENTAR","folder":"Complementares"}]
   IMAP_AUTHSERV_ID=mx.google.com   # quem grava o Authentication-Results no Gmail
   ```
3. Rode `bun run test:smtp voce@exemplo.com` e `bun run test:imap`. O `test:imap` lista
   os 5 últimos assuntos de cada caixa e não marca nada como lido.

Atenção: com a leitura ligada, o worker **importa** os e-mails não lidos da caixa e os
marca como lidos. Use uma conta ou um marcador de teste.

Com o Google Workspace da instituição dá para usar `SMTP_AUTH=service-account`: a conta
de serviço precisa de delegação em todo o domínio com o escopo
`https://mail.google.com/`. Ela personifica `SMTP_USER` (ou o endereço de `MAIL_FROM`).

### Checklist para o NTInf

- **Domínio e DNS** do sistema apontando para o servidor; portas **80 e 443** abertas
  para a internet (HTTPS automático pelo Caddy).
- **Pasta de backups**: um Shared Drive (ou pasta dele) para `BACKUP_DRIVE_FOLDER_ID`,
  com a conta de serviço como Gerente de conteúdo; e onde guardar a
  `BACKUP_ENCRYPTION_KEY` fora do servidor.
- **Modo demonstração desligado**: `DEMO_LOGIN` ausente ou `false` no `.env`.
- **Monitoramento**: se houver monitor externo (ex.: Zabbix), combinar o
  `HEALTH_TOKEN` para `/api/health`; senão, ele já responde da rede interna.

- **SMTP**: host, porta e segurança (465/SSL ou 587/STARTTLS).
- **Autenticação SMTP**: usuário e senha, OAuth2 ou relay sem autenticação por IP.
  Isso define `SMTP_AUTH`.
- **Remetente permitido** (`MAIL_FROM`): qual endereço ou alias o servidor aceita
  como `From`.
- **IMAP**: se está habilitado para as caixas, e com qual host, porta e segurança
  (normalmente 993/SSL).
- **Caixas por modalidade**: contas separadas ou uma conta com pastas. Também a
  credencial de cada uma (vira `IMAP_MAILBOXES`).
- **IP de saída do servidor** do sistema, para liberar no relay ou no firewall (SMTP e
  IMAP).
- Se o servidor de entrada grava **`Authentication-Results`** (DKIM/DMARC) e com qual
  authserv-id. Isso vira `IMAP_AUTHSERV_ID`, que é obrigatória. Sem esse cabeçalho,
  todo e-mail é recusado, a menos que se desligue `IMAP_REQUIRE_SENDER_AUTH`, o que
  não é recomendado.
- **Limites de envio** (mensagens por minuto ou por dia) e tamanho máximo de anexo.
- Se há **SPF, DKIM e DMARC** configurados para o domínio do remetente, para os e-mails
  não caírem no spam.
