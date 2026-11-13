# Avisos por email: novidades para alunos e marcos de horas para responsáveis

## Intenção

- **Alunos** recebem um email a cada novidade nos seus pedidos de horas (Complementares, Extensão, Estágio).
- **Responsáveis** por cada tipo de hora (admins com `canManageComplementar`, `canManageExtensao`, `canManageEstagio`) recebem um email quando um aluno:
  - completa **270h de Complementares** (IN 01/2024 CCOMP, Art. 2º);
  - completa **330h de Extensão**;
  - atinge o **máximo de 180h de Estágio** (Anexo I, "Estágio não obrigatório ou Trainee").

O objetivo é que a coordenação saiba, sem precisar consultar o sistema, quando um aluno está pronto para o registro das horas (Art. 3º: a documentação só é analisada quando o aluno já cumpriu a totalidade).

## Objetivos / não-objetivos

- Objetivo: cada aviso de marco é enviado **uma única vez** por aluno e por tipo.
- Objetivo: nenhum envio de email bloqueia ou derruba a request (reaproveita `enqueueEmail`).
- Não-objetivo: tela para editar os limites; resumo periódico; preferências de notificação.
- Anti-objetivo: o responsável receber o mesmo aviso repetido quando um certificado é reavaliado.

## Abordagens consideradas

1. **Marcar o envio no `User` (escolhida).** Três datas nulas no `User`; uma função central recalcula os totais aprovados e envia o aviso só se a data ainda estiver vazia, gravando-a em seguida. Idempotente e centralizada.
2. Comparar o total antes/depois em cada rota, sem migration. Reenvia em ciclos de rejeição/reaprovação e espalha a lógica.
3. Job periódico varrendo alunos. Atrasa o aviso e adiciona uma peça nova à infra.

## Design

### Banco (migration)
- `User`: `complementarCompletedNotifiedAt DateTime?`, `extensaoCompletedNotifiedAt DateTime?`, `estagioCapNotifiedAt DateTime?`.
- `SystemConfig`: defaults `complementarLimit = 270`, `extensaoLimit = 330`; a migration também atualiza a linha `current_config` existente.
- Teto de estágio: reaproveita `COMPLEMENTAR_HOUR_TYPE_CAPS.ESTAGIO_NAO_OBRIGATORIO_TRAINEE` (180h), sem campo novo.

### Cálculo dos totais (somente certificados `APPROVED`)
- **Estágio** = soma de `hours` dos certificados com `internshipId` não nulo.
- **Complementares** = soma dos certificados `COMPLEMENTAR` com `internshipId` nulo + `min(estágio, 180)`.
- **Extensão** = soma dos certificados `EXTENSAO` com `extensionProjectId` não nulo.
- O cálculo atual de uso de extensão (`getExtensionUsedHours`, que inclui pendentes) continua igual e segue servindo só como teto de envio.

### Disparo
- Novo módulo `lib/email/hour-milestones.ts` com `notifyHourMilestones(userId)`:
  - calcula os três totais;
  - para cada marco atingido cuja data esteja nula, faz um `updateMany` condicional (`where: { id, <campo>: null }`) e, só se atualizou 1 linha, enfileira emails para todos os admins `role = ADMIN`, `accessStatus = APPROVED`, com a permissão do tipo. O update condicional evita envio duplicado em requests concorrentes.
- Chamado após aprovar horas em:
  - `app/api/admin/uploads/_shared.ts` (certificado complementar aprovado);
  - `app/api/admin/extensions/[id]/certificate/route.ts` (certificado de extensão aprovado);
  - `app/api/admin/internships/[id]/hours/route.ts` (horas de estágio definidas — afeta Estágio e Complementares).
- Erros no cálculo/envio são logados e não alteram a resposta da rota.
- Novo template `hourMilestoneEmail` em `lib/email/templates.ts`: nome e email do aluno, tipo, total atingido e o limite.

### Emails para alunos
- Já existentes em todas as rotas de admin que alteram pedidos. O builder confere cada ramo dessas rotas e cobre qualquer mudança de status que hoje saia sem email.

## Decisões deixadas ao builder (chamadas minhas)
- Se o total voltar a ficar abaixo do limite (certificado revertido), a data **não** é limpa — o aviso não é reenviado.
- Alunos que já passaram do limite antes do deploy recebem o aviso na próxima aprovação de horas deles (não há disparo retroativo em massa).
- Texto exato dos emails, em português, no mesmo estilo de `studentStatusUpdateEmail`.
