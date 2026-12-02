/**
 * Textos da auditoria na interface (pt-BR). Ações e campos desconhecidos
 * aparecem com o código interno — nunca quebram a tela.
 */

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "access.denied": "Acesso negado",
  "auth.login.success": "Entrou no sistema",
  "auth.login.failure": "Tentativa de entrada recusada",
  "auth.logout": "Saiu do sistema",
  "user.create": "Conta criada",
  "user.access.update": "Acesso do usuário alterado",
  "user.permission.update": "Permissões alteradas",
  "certificate.create": "Certificado enviado",
  "certificate.delete": "Certificado excluído",
  "certificate.review": "Certificado avaliado",
  "ai.evaluation.review": "Comparação da análise de IA avaliada",
  "ai.evaluation.import": "E-mail importado para avaliação da IA",
  "ai.evaluation.gmail.import": "Pedidos importados do Gmail para avaliação da IA",
  "ai.evaluation.queue.retry": "Análise da amostra reenviada à fila",
  "ai.evaluation.queue.fail": "Amostra não enviada à fila de análise",
  "ai.evaluation.gmail.connect": "Caixa do Gmail conectada à avaliação da IA",
  "ai.evaluation.gmail.disconnect": "Caixa do Gmail desconectada da avaliação da IA",
  "ai.evaluation.analysis.complete": "Análise de amostra pela IA concluída",
  "ai.evaluation.analysis.fail": "Análise de amostra pela IA falhou",
  "certificate.ai_analysis.complete": "Pré-análise automática concluída",
  "certificate.ai_analysis.fail": "Pré-análise automática falhou",
  "extension.project.create": "Projeto de extensão enviado",
  "extension.project.resubmit": "Projeto de extensão reenviado",
  "extension.project.review": "Projeto de extensão avaliado",
  "extension.certificate.upload": "Certificado de extensão enviado",
  "extension.certificate.review": "Certificado de extensão avaliado",
  "internship.create": "Estágio iniciado",
  "internship.resubmit": "Termo de estágio reenviado",
  "internship.submission.review": "Termo de estágio avaliado",
  "internship.document.upload": "Documento de estágio enviado",
  "internship.document.review": "Documento de estágio avaliado",
  "internship.hours.update": "Horas de estágio definidas",
  "internship.finalize": "Estágio finalizado",
  "mail.send.failed": "E-mail não enviado",
  "mail.inbound.processed": "E-mail recebido processado",
  "mail.classification.update": "Regras de classificação de e-mail alteradas",
  "mail.inbox.import.request": "Importação manual de e-mail solicitada",
  "mail.inbox.review.retry": "E-mail da fila de revisão reenviado para processamento",
  "mail.inbound.review.update": "Dados do e-mail ajustados durante a revisão",
  "backup.run": "Backup do banco",
  "backup.restore": "Backup restaurado",
  "audit.export": "Auditoria exportada",
  "audit.verify": "Integridade da auditoria verificada",
  "audit.purge": "Registros antigos apagados (retenção)",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  User: "Usuário",
  Certificate: "Certificado",
  ExtensionProject: "Projeto de extensão",
  Internship: "Estágio",
  SystemSetting: "Configuração",
  InboundEmail: "E-mail recebido",
  AiEvaluationReview: "Comparação da análise de IA",
  MailJob: "Envio de e-mail",
  Backup: "Backup",
};

export const AUDIT_OUTCOME_LABELS = {
  success: "Concluído",
  denied: "Negado",
  error: "Erro",
} as const;

export const AUDIT_ACTOR_TYPE_LABELS = {
  user: "Pessoa",
  system: "Sistema",
  worker: "Serviço automático",
} as const;

const FIELD_LABELS: Record<string, string> = {
  status: "Situação",
  accessStatus: "Acesso",
  role: "Perfil",
  hours: "Horas",
  feedback: "Motivo da recusa",
  complementarHourType: "Tipo de hora",
  title: "Título",
  coordinatorName: "Coordenador(a)",
  coordinatorEmail: "E-mail do(a) coordenador(a)",
  coordinatorInstitution: "Instituição",
  workPlan: "Plano de trabalho",
  company: "Empresa",
  supervisor: "Supervisor(a)",
  start: "Início",
  end: "Término",
  projectStatus: "Situação do projeto",
  canManageComplementar: "Permissão: complementar",
  canManageExtensao: "Permissão: extensão",
  canManageEstagio: "Permissão: estágio",
  canManageUsers: "Permissão: usuários",
  canViewAuditLog: "Permissão: auditoria",
  aiStatus: "Pré-análise",
  aiDecision: "Sugestão da pré-análise",
  aiSuggestedHours: "Horas sugeridas",
  aiSuggestedHourType: "Tipo sugerido",
};

export function auditActionLabel(action: string) {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  const settings = /^settings\.(.+)\.update$/.exec(action);
  if (settings) return `Configuração alterada (${settings[1]})`;
  return action;
}

export function auditEntityLabel(entityType: string | null) {
  return entityType ? (AUDIT_ENTITY_LABELS[entityType] ?? entityType) : "—";
}

export function auditFieldLabel(field: string) {
  return FIELD_LABELS[field] ?? field;
}

const VALUE_LABELS: Record<string, string> = {
  APPROVED: "Aprovado",
  REJECTED: "Recusado",
  PENDING: "Pendente",
  ACTIVE: "Ativo",
  COMPLETED: "Concluído",
  TERMINATED: "Encerrado",
  ADMIN: "Admin",
  STUDENT: "Aluno",
  QUEUED: "Na fila",
  PROCESSING: "Em análise",
  FAILED: "Falhou",
};

/** Valor de `changes` legível (datas, booleanos, enums). */
export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "string") {
    if (VALUE_LABELS[value]) return VALUE_LABELS[value];
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
      return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value));
    }
    return value;
  }
  if (typeof value === "number") return String(value);
  return JSON.stringify(value);
}
