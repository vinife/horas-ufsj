/**
 * Templates de e-mail editáveis em Configurações → E-mail → Templates.
 *
 * Módulo puro (navegador e servidor): define os templates, as variáveis de
 * cada um e o renderizador. O texto salvo pelo admin fica na configuração
 * "mail.templates"; sem ele, valem os padrões abaixo.
 *
 * Formato do corpo: texto simples. Linha em branco separa parágrafos,
 * **texto** fica em negrito e {{variavel}} é trocada pelo valor (sempre
 * escapado — nada digitado por usuários entra cru no HTML).
 */

export type TemplateVariable = {
  name: string;
  description: string;
  /** Valor fictício usado na prévia */
  example: string;
  /** HTML pronto gerado pelo sistema (ex.: tabela do resumo) */
  html?: boolean;
};

export type TemplateContent = { subject: string; title: string; body: string };

export type TemplateDefinition = {
  id: TemplateId;
  label: string;
  description: string;
  variables: TemplateVariable[];
  defaults: TemplateContent;
};

export const TEMPLATE_IDS = [
  "studentStatus",
  "hourMilestone",
  "adminDigest",
  "coordinatorNotification",
] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

const DIGEST_TABLE_EXAMPLE = digestTableHtml([
  { label: "Horas complementares", newCount: 3, pendingCount: 5 },
  { label: "Extensão", newCount: 1, pendingCount: 2 },
]);

export const EMAIL_TEMPLATES: Record<TemplateId, TemplateDefinition> = {
  studentStatus: {
    id: "studentStatus",
    label: "Novidade para o aluno",
    description:
      "Enviado ao aluno quando um certificado, projeto de extensão ou estágio é aprovado, recusado ou precisa de ação.",
    variables: [
      { name: "nome", description: "Nome do aluno", example: "Ana Souza" },
      { name: "item", description: "Item afetado (ex.: certificado, projeto)", example: "Certificado \"Semana da Computação\"" },
      { name: "status", description: "Resumo da novidade", example: "Aprovado" },
      { name: "mensagem", description: "Detalhes (motivo da recusa, horas concedidas…)", example: "Foram concedidas 20 horas." },
    ],
    defaults: {
      subject: "[Horas UFSJ] {{item}} — {{status}}",
      title: "{{status}}",
      body: [
        "Olá, {{nome}},",
        "Há uma novidade em **{{item}}**:",
        "{{mensagem}}",
        "Acesse o sistema para mais detalhes.",
      ].join("\n\n"),
    },
  },
  hourMilestone: {
    id: "hourMilestone",
    label: "Aluno atingiu o total de horas",
    description:
      "Enviado ao responsável quando um aluno completa as horas complementares ou de extensão, ou atinge o limite de estágio.",
    variables: [
      { name: "nome", description: "Nome do responsável", example: "Prof. Carlos" },
      { name: "aluno", description: "Nome do aluno", example: "Ana Souza" },
      { name: "emailAluno", description: "E-mail do aluno", example: "ana@aluno.ufsj.edu.br" },
      { name: "marco", description: "O que foi atingido", example: "Aluno completou as horas complementares" },
      { name: "horas", description: "Horas aprovadas", example: "275" },
      { name: "limite", description: "Total exigido ou limite", example: "270" },
    ],
    defaults: {
      subject: "[Horas UFSJ] {{marco}} — {{aluno}}",
      title: "{{marco}}",
      body: [
        "Olá, {{nome}},",
        "O(a) aluno(a) **{{aluno}}** ({{emailAluno}}) está com **{{horas}}h** aprovadas, de **{{limite}}h**.",
        "Acesse o sistema para mais detalhes.",
      ].join("\n\n"),
    },
  },
  adminDigest: {
    id: "adminDigest",
    label: "Resumo diário dos responsáveis",
    description:
      "Enviado de segunda a sexta aos responsáveis com o que chegou desde o último resumo.",
    variables: [
      { name: "nome", description: "Nome do responsável", example: "Prof. Carlos" },
      { name: "novidades", description: "Quantidade de novidades (ex.: 3 novidades)", example: "4 novidades" },
      { name: "tabela", description: "Tabela com novos e pendentes por área", example: DIGEST_TABLE_EXAMPLE, html: true },
    ],
    defaults: {
      subject: "[Horas UFSJ] {{novidades}} para avaliar",
      title: "Novidades no Horas UFSJ",
      body: [
        "Olá, {{nome}},",
        "Chegaram novos itens nas áreas sob sua responsabilidade desde o último resumo:",
        "{{tabela}}",
        "Acesse o sistema para avaliá-los.",
      ].join("\n\n"),
    },
  },
  coordinatorNotification: {
    id: "coordinatorNotification",
    label: "Coordenador indicado em projeto de extensão",
    description:
      "Enviado ao coordenador informado pelo aluno ao cadastrar um projeto de extensão.",
    variables: [
      { name: "nome", description: "Nome do coordenador", example: "Profa. Beatriz" },
      { name: "aluno", description: "Nome do aluno", example: "Ana Souza" },
      { name: "projeto", description: "Título do projeto", example: "Robótica nas escolas" },
    ],
    defaults: {
      subject: "[Horas UFSJ] Você foi indicado como coordenador de \"{{projeto}}\"",
      title: "Você foi indicado como coordenador",
      body: [
        "Olá, {{nome}},",
        "O(a) aluno(a) **{{aluno}}** cadastrou o projeto de extensão **\"{{projeto}}\"** no Sistema de Horas UFSJ, indicando você como coordenador(a).",
        "O projeto está em avaliação pela coordenação de extensão. Caso tenha dúvidas, entre em contato com o aluno ou com a coordenação.",
      ].join("\n\n"),
    },
  },
};

export function defaultTemplateContents(): Record<TemplateId, TemplateContent> {
  return Object.fromEntries(
    TEMPLATE_IDS.map((id) => [id, { ...EMAIL_TEMPLATES[id].defaults }]),
  ) as Record<TemplateId, TemplateContent>;
}

// ---------------------------------------------------------------- renderização

/** Valores vindos de usuários (nomes, títulos, motivos) nunca entram crus no HTML. */
export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function wrapEmailBody(title: string, bodyHtml: string) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #1f2937;">
      <h2 style="font-size: 18px; margin-bottom: 16px;">${escapeHtml(title)}</h2>
      ${bodyHtml}
      <p style="margin-top: 24px; font-size: 12px; color: #6b7280;">
        Esta é uma mensagem automática do Sistema de Horas UFSJ. Não responda a este e-mail.
      </p>
    </div>
  `;
}

export type DigestRow = { label: string; newCount: number; pendingCount: number };

export function digestTableHtml(sections: DigestRow[]) {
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
  return `
    <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
      <tr>
        <th style="padding: 8px; text-align: left; border-bottom: 2px solid #d1d5db;">Área</th>
        <th style="padding: 8px; text-align: right; border-bottom: 2px solid #d1d5db;">Novos</th>
        <th style="padding: 8px; text-align: right; border-bottom: 2px solid #d1d5db;">Pendentes</th>
      </tr>
      ${rows}
    </table>`;
}

const VARIABLE = /\{\{\s*(\w+)\s*\}\}/g;

/** Troca as variáveis num texto simples (assunto/título). Desconhecidas ficam como estão. */
function fillPlain(text: string, vars: Record<string, string>, htmlVars: Set<string>) {
  return text.replace(VARIABLE, (match, name: string) =>
    name in vars && !htmlVars.has(name) ? vars[name] : match,
  );
}

function renderBody(body: string, vars: Record<string, string>, htmlVars: Set<string>) {
  return body
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => {
      // Variável HTML sozinha no parágrafo (ex.: tabela) entra como bloco.
      const only = /^\{\{\s*(\w+)\s*\}\}$/.exec(paragraph);
      if (only && htmlVars.has(only[1]) && only[1] in vars) return vars[only[1]];

      const html = escapeHtml(paragraph)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>")
        .replace(VARIABLE, (match, name: string) => {
          if (!(name in vars)) return match;
          return htmlVars.has(name) ? vars[name] : escapeHtml(vars[name]);
        });
      return `<p>${html}</p>`;
    })
    .join("\n");
}

export function renderTemplate(
  id: TemplateId,
  content: TemplateContent,
  vars: Record<string, string>,
) {
  const htmlVars = new Set(
    EMAIL_TEMPLATES[id].variables.filter((v) => v.html).map((v) => v.name),
  );
  const subject = fillPlain(content.subject, vars, htmlVars).replace(/\s*\n\s*/g, " ").trim();
  const title = fillPlain(content.title, vars, htmlVars).trim();
  return { subject, html: wrapEmailBody(title, renderBody(content.body, vars, htmlVars)) };
}

/** Prévia com os dados fictícios das variáveis. */
export function renderTemplatePreview(id: TemplateId, content: TemplateContent) {
  const vars = Object.fromEntries(
    EMAIL_TEMPLATES[id].variables.map((variable) => [variable.name, variable.example]),
  );
  return renderTemplate(id, content, vars);
}
