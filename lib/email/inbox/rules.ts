import { z } from "zod";

export const EMAIL_RULE_SET_KEYS = [
  "COMPLEMENTAR",
  "EXTENSAO",
  "ESTAGIO",
  "AI_EVALUATION",
] as const;
export type EmailRuleSetKey = (typeof EMAIL_RULE_SET_KEYS)[number];

export const EMAIL_RULE_FIELDS = [
  "FROM",
  "TO",
  "SUBJECT",
  "BODY",
  "ATTACHMENT",
  "ATTACHMENT_FILENAME",
  "ATTACHMENT_MIME",
] as const;
export type EmailRuleField = (typeof EMAIL_RULE_FIELDS)[number];

export const EMAIL_RULE_OPERATORS = [
  "CONTAINS",
  "NOT_CONTAINS",
  "EQUALS",
  "STARTS_WITH",
  "ENDS_WITH",
  "EXISTS",
  "NOT_EXISTS",
  "IS_IMAGE",
  "IS_PDF",
] as const;
export type EmailRuleOperator = (typeof EMAIL_RULE_OPERATORS)[number];

export const EMAIL_RULE_ACTIONS = [
  "IGNORE",
  "COMPLEMENTAR_CERTIFICATE",
  "EXTENSION_PROJECT",
  "EXTENSION_CERTIFICATE",
  "INTERNSHIP_INITIAL",
  "INTERNSHIP_EXTENSION",
  "INTERNSHIP_PARTIAL_REPORT",
  "INTERNSHIP_COMPLETION_TERM",
  "INTERNSHIP_FINAL_REPORT",
  "INTERNSHIP_TERMINATION_TERM",
  "AI_REQUEST",
  "AI_ADMIN_RESPONSE",
] as const;
export type EmailRuleAction = (typeof EMAIL_RULE_ACTIONS)[number];

export type EmailRuleCondition = {
  kind: "condition";
  id: string;
  field: EmailRuleField;
  operator: EmailRuleOperator;
  value: string;
};
export type EmailRuleGroup = {
  kind: "group";
  id: string;
  logic: "AND" | "OR";
  children: EmailRuleNode[];
};
export type EmailRuleNode = EmailRuleCondition | EmailRuleGroup;
export type EmailClassificationRule = {
  id: string;
  name: string;
  enabled: boolean;
  when: EmailRuleGroup;
  action: EmailRuleAction;
};

const conditionSchema = z.object({
  kind: z.literal("condition"),
  id: z.string().min(1).max(100),
  field: z.enum(EMAIL_RULE_FIELDS),
  operator: z.enum(EMAIL_RULE_OPERATORS),
  value: z.string().max(500),
});
const nodeSchema: z.ZodType<EmailRuleNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    conditionSchema,
    z.object({
      kind: z.literal("group"),
      id: z.string().min(1).max(100),
      logic: z.enum(["AND", "OR"]),
      children: z.array(nodeSchema).min(1).max(30),
    }),
  ]),
);
const emailRuleBaseSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(120),
  enabled: z.boolean(),
  when: z.object({
    kind: z.literal("group"),
    id: z.string().min(1).max(100),
    logic: z.enum(["AND", "OR"]),
    children: z.array(nodeSchema).min(1).max(30),
  }),
  action: z.enum(EMAIL_RULE_ACTIONS),
});
export const emailRuleSchema: z.ZodType<EmailClassificationRule> = emailRuleBaseSchema.superRefine((rule, ctx) => {
  let count = 0;
  const inspect = (node: EmailRuleNode, depth: number, path: (string | number)[]) => {
    count += 1;
    if (count > 60) {
      ctx.addIssue({ code: "custom", path, message: "A regra excede o limite de condições." });
      return;
    }
    if (depth > 4) {
      ctx.addIssue({ code: "custom", path, message: "Use no máximo quatro níveis de grupos." });
      return;
    }
    if (node.kind === "condition") {
      const allowed = node.field === "ATTACHMENT"
        ? ["EXISTS", "NOT_EXISTS"]
        : node.field === "ATTACHMENT_MIME"
          ? ["IS_IMAGE", "IS_PDF", "EQUALS", "CONTAINS"]
          : ["CONTAINS", "NOT_CONTAINS", "EQUALS", "STARTS_WITH", "ENDS_WITH"];
      if (!allowed.includes(node.operator)) {
        ctx.addIssue({ code: "custom", path: [...path, "operator"], message: "Esse operador não se aplica ao campo." });
      }
      if (!["EXISTS", "NOT_EXISTS", "IS_IMAGE", "IS_PDF"].includes(node.operator) && !node.value.trim()) {
        ctx.addIssue({ code: "custom", path: [...path, "value"], message: "Informe o valor da condição." });
      }
      return;
    }
    node.children.forEach((child, index) => inspect(child, depth + 1, [...path, "children", index]));
  };
  inspect(rule.when, 1, ["when"]);
});
export const emailRuleSetSchema = z.array(emailRuleSchema).max(100);

export type EmailRuleAttachment = {
  fileName: string;
  mimeType: string;
};
export type EmailRuleMessage = {
  from: string;
  to?: string;
  subject: string;
  body: string;
  attachments: EmailRuleAttachment[];
};

export const EMAIL_RULE_ACTIONS_BY_SET: Record<EmailRuleSetKey, readonly EmailRuleAction[]> = {
  COMPLEMENTAR: ["COMPLEMENTAR_CERTIFICATE", "IGNORE"],
  EXTENSAO: ["EXTENSION_PROJECT", "EXTENSION_CERTIFICATE", "IGNORE"],
  ESTAGIO: [
    "INTERNSHIP_INITIAL",
    "INTERNSHIP_EXTENSION",
    "INTERNSHIP_PARTIAL_REPORT",
    "INTERNSHIP_COMPLETION_TERM",
    "INTERNSHIP_FINAL_REPORT",
    "INTERNSHIP_TERMINATION_TERM",
    "IGNORE",
  ],
  AI_EVALUATION: ["AI_REQUEST", "AI_ADMIN_RESPONSE", "IGNORE"],
};

function valuesFor(message: EmailRuleMessage, field: EmailRuleField): string[] {
  switch (field) {
    case "FROM": return [message.from];
    case "TO": return [message.to ?? ""];
    case "SUBJECT": return [message.subject];
    case "BODY": return [message.body];
    case "ATTACHMENT": return message.attachments.length ? ["true"] : [];
    case "ATTACHMENT_FILENAME": return message.attachments.map((attachment) => attachment.fileName);
    case "ATTACHMENT_MIME": return message.attachments.map((attachment) => attachment.mimeType);
  }
}

function matchesValue(actual: string, condition: EmailRuleCondition): boolean {
  const left = actual.toLocaleLowerCase();
  const right = condition.value.toLocaleLowerCase();
  switch (condition.operator) {
    case "CONTAINS": return left.includes(right);
    case "NOT_CONTAINS": return !left.includes(right);
    case "EQUALS": return left === right;
    case "STARTS_WITH": return left.startsWith(right);
    case "ENDS_WITH": return left.endsWith(right);
    case "EXISTS": return true;
    case "NOT_EXISTS": return false;
    case "IS_IMAGE": return left.startsWith("image/");
    case "IS_PDF": return left === "application/pdf";
  }
}

function matchesCondition(message: EmailRuleMessage, condition: EmailRuleCondition): boolean {
  const values = valuesFor(message, condition.field);
  if (condition.operator === "EXISTS") return values.length > 0;
  if (condition.operator === "NOT_EXISTS") return values.length === 0;
  if (condition.operator === "NOT_CONTAINS") {
    return values.length > 0 && values.every((value) => matchesValue(value, condition));
  }
  return values.some((value) => matchesValue(value, condition));
}

function matchesNode(message: EmailRuleMessage, node: EmailRuleNode): boolean {
  if (node.kind === "condition") return matchesCondition(message, node);
  const results = node.children.map((child) => matchesNode(message, child));
  return node.logic === "AND" ? results.every(Boolean) : results.some(Boolean);
}

export function classifyEmail(
  rules: readonly EmailClassificationRule[],
  message: EmailRuleMessage,
): EmailClassificationRule | null {
  return rules.find((rule) => rule.enabled && matchesNode(message, rule.when)) ?? null;
}

export function isActionAllowedForRuleSet(key: EmailRuleSetKey, action: EmailRuleAction) {
  return EMAIL_RULE_ACTIONS_BY_SET[key].includes(action);
}

export function emailRuleSetKeyForModality(modality: string): EmailRuleSetKey | null {
  return modality === "COMPLEMENTAR" || modality === "EXTENSAO" || modality === "ESTAGIO"
    ? modality
    : null;
}
