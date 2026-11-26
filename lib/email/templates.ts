import type { MilestoneKind } from "@/lib/hour-milestones/rules";
import {
  digestTableHtml,
  EMAIL_TEMPLATES,
  renderTemplate,
  type DigestRow,
  type TemplateContent,
} from "./template-definitions";

/**
 * Monta cada e-mail a partir do template (texto editável pelo admin em
 * Configurações). `content` vem de `getTemplateContent(id)`
 * (lib/email/template-content.ts); sem ele, vale o texto padrão.
 */

/**
 * Notifica o aluno sobre uma novidade em qualquer um dos 3 cards
 * (Complementar, Extensão, Estágio): aprovação, recusa, horas concedidas etc.
 */
export function studentStatusUpdateEmail(
  {
    studentName,
    itemLabel,
    statusHeadline,
    message,
  }: {
    studentName: string;
    itemLabel: string;
    statusHeadline: string;
    message: string;
  },
  content: TemplateContent = EMAIL_TEMPLATES.studentStatus.defaults,
) {
  return renderTemplate("studentStatus", content, {
    nome: studentName,
    item: itemLabel,
    status: statusHeadline,
    mensagem: message,
  });
}

const HOUR_MILESTONE_HEADLINES: Record<MilestoneKind, string> = {
  COMPLEMENTAR: "Aluno completou as horas complementares",
  EXTENSAO: "Aluno completou as horas de extensão",
  ESTAGIO: "Aluno atingiu o máximo de horas de estágio",
};

/**
 * Notifica o responsável por um tipo de hora que um aluno completou o total
 * exigido (Complementares/Extensão) ou atingiu o limite (Estágio).
 */
export function hourMilestoneEmail(
  {
    adminName,
    studentName,
    studentEmail,
    kind,
    totalHours,
    limitHours,
  }: {
    adminName: string;
    studentName: string;
    studentEmail: string;
    kind: MilestoneKind;
    totalHours: number;
    limitHours: number;
  },
  content: TemplateContent = EMAIL_TEMPLATES.hourMilestone.defaults,
) {
  return renderTemplate("hourMilestone", content, {
    nome: adminName,
    aluno: studentName,
    emailAluno: studentEmail,
    marco: HOUR_MILESTONE_HEADLINES[kind],
    horas: String(totalHours),
    limite: String(limitHours),
  });
}

export type AdminDigestSection = DigestRow;

/**
 * E-mail de novidades do responsável: o que chegou desde o último resumo em
 * cada área que ele administra, junto com o total ainda pendente.
 */
export function adminDigestEmail(
  {
    adminName,
    sections,
  }: {
    adminName: string;
    sections: AdminDigestSection[];
  },
  content: TemplateContent = EMAIL_TEMPLATES.adminDigest.defaults,
) {
  const totalNew = sections.reduce((sum, section) => sum + section.newCount, 0);
  return renderTemplate("adminDigest", content, {
    nome: adminName,
    novidades: `${totalNew} ${totalNew === 1 ? "novidade" : "novidades"}`,
    tabela: digestTableHtml(sections),
  });
}

/**
 * Notifica o coordenador citado num novo projeto de extensão.
 */
export function coordinatorNotificationEmail(
  {
    coordinatorName,
    studentName,
    projectTitle,
  }: {
    coordinatorName: string;
    studentName: string;
    projectTitle: string;
  },
  content: TemplateContent = EMAIL_TEMPLATES.coordinatorNotification.defaults,
) {
  return renderTemplate("coordinatorNotification", content, {
    nome: coordinatorName,
    aluno: studentName,
    projeto: projectTitle,
  });
}
