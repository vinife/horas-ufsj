import type { MilestoneKind } from "@/lib/hour-milestones/rules";

/** Valores vindos de usuários (nomes, títulos, motivos) nunca entram crus no HTML. */
function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapEmailBody(title: string, bodyHtml: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1f2937;">
      <h2 style="font-size: 18px; margin-bottom: 16px;">${escapeHtml(title)}</h2>
      ${bodyHtml}
      <p style="margin-top: 24px; font-size: 12px; color: #6b7280;">
        Esta é uma mensagem automática do Sistema de Horas UFSJ. Não responda a este email.
      </p>
    </div>
  `;
}

/**
 * Notifica o aluno sobre uma novidade em qualquer um dos 3 cards
 * (Complementar, Extensão, Estágio): aprovação, rejeição, horas concedidas etc.
 */
export function studentStatusUpdateEmail({
  studentName,
  itemLabel,
  statusHeadline,
  message,
}: {
  studentName: string;
  itemLabel: string;
  statusHeadline: string;
  message: string;
}) {
  const subject = `[Horas UFSJ] ${itemLabel} — ${statusHeadline}`;
  const html = wrapEmailBody(statusHeadline, `
    <p>Olá, ${escapeHtml(studentName)},</p>
    <p>Há uma novidade em <strong>${escapeHtml(itemLabel)}</strong>:</p>
    <p style="padding: 12px; background: #f3f4f6; border-radius: 8px;">${escapeHtml(message)}</p>
    <p>Acesse o sistema para mais detalhes.</p>
  `);

  return { subject, html };
}

const HOUR_MILESTONE_HEADLINES: Record<MilestoneKind, string> = {
  COMPLEMENTAR: "Aluno completou as horas complementares",
  EXTENSAO: "Aluno completou as horas de extensão",
  ESTAGIO: "Aluno atingiu o máximo de horas de estágio",
};

/**
 * Notifica o responsável por um tipo de hora que um aluno completou o total
 * exigido (Complementares/Extensão) ou atingiu o teto (Estágio).
 */
export function hourMilestoneEmail({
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
}) {
  const headline = HOUR_MILESTONE_HEADLINES[kind];
  const subject = `[Horas UFSJ] ${headline} — ${studentName}`;
  const html = wrapEmailBody(headline, `
    <p>Olá, ${escapeHtml(adminName)},</p>
    <p>
      O(a) aluno(a) <strong>${escapeHtml(studentName)}</strong> (${escapeHtml(studentEmail)}) está com
      <strong>${totalHours}h</strong> aprovadas, de <strong>${limitHours}h</strong>.
    </p>
    <p>Acesse o sistema para mais detalhes.</p>
  `);

  return { subject, html };
}

export type AdminDigestSection = {
  label: string;
  newCount: number;
  pendingCount: number;
};

/**
 * E-mail de novidades do responsável: o que chegou desde o último resumo em
 * cada área que ele administra, junto com o total ainda pendente.
 */
export function adminDigestEmail({
  adminName,
  sections,
}: {
  adminName: string;
  sections: AdminDigestSection[];
}) {
  const totalNew = sections.reduce((sum, section) => sum + section.newCount, 0);
  const subject = `[Horas UFSJ] ${totalNew} ${totalNew === 1 ? "novidade" : "novidades"} para avaliar`;
  const rows = sections
    .map(
      (section) => `
        <tr>
          <td style="padding: 8px; border-bottom: 1px solid #e5e7eb;">${escapeHtml(section.label)}</td>
          <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right;"><strong>${section.newCount}</strong></td>
          <td style="padding: 8px; border-bottom: 1px solid #e5e7eb; text-align: right;">${section.pendingCount}</td>
        </tr>`,
    )
    .join("");
  const html = wrapEmailBody("Novidades no Sistema de Horas", `
    <p>Olá, ${escapeHtml(adminName)},</p>
    <p>Chegaram novos itens nas áreas sob sua responsabilidade desde o último resumo:</p>
    <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
      <tr>
        <th style="padding: 8px; text-align: left; border-bottom: 2px solid #d1d5db;">Área</th>
        <th style="padding: 8px; text-align: right; border-bottom: 2px solid #d1d5db;">Novos</th>
        <th style="padding: 8px; text-align: right; border-bottom: 2px solid #d1d5db;">Pendentes</th>
      </tr>
      ${rows}
    </table>
    <p>Acesse o sistema para avaliá-los.</p>
  `);

  return { subject, html };
}

/**
 * Notifica o coordenador citado numa nova proposta de projeto de extensão.
 */
export function coordinatorNotificationEmail({
  coordinatorName,
  studentName,
  projectTitle,
}: {
  coordinatorName: string;
  studentName: string;
  projectTitle: string;
}) {
  const subject = `[Horas UFSJ] Você foi indicado como coordenador de "${projectTitle}"`;
  const html = wrapEmailBody("Você foi indicado como coordenador", `
    <p>Olá, ${escapeHtml(coordinatorName)},</p>
    <p>
      O(a) aluno(a) <strong>${escapeHtml(studentName)}</strong> cadastrou o projeto de
      extensão <strong>"${escapeHtml(projectTitle)}"</strong> no Sistema de Horas UFSJ,
      indicando você como coordenador(a).
    </p>
    <p>
      A proposta está em avaliação pela coordenação de extensão. Caso tenha
      dúvidas, entre em contato com o aluno ou com a coordenação.
    </p>
  `);

  return { subject, html };
}
