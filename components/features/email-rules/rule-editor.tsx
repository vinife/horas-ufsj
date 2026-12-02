"use client";

import * as React from "react";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { Input } from "@/components/ui/input";
import {
  EMAIL_RULE_ACTIONS_BY_SET,
  EMAIL_RULE_FIELDS,
  type EmailClassificationRule,
  type EmailRuleAction,
  type EmailRuleCondition,
  type EmailRuleField,
  type EmailRuleGroup,
  type EmailRuleNode,
  type EmailRuleOperator,
  type EmailRuleSetKey,
} from "@/lib/email/inbox/rules";
import { toast } from "sonner";

const FIELD_LABELS: Record<EmailRuleField, string> = {
  FROM: "Remetente",
  TO: "Destinatário",
  SUBJECT: "Assunto",
  BODY: "Corpo do e-mail",
  ATTACHMENT: "Anexo",
  ATTACHMENT_FILENAME: "Nome do anexo",
  ATTACHMENT_MIME: "Tipo do anexo",
};
const OPERATOR_LABELS: Record<EmailRuleOperator, string> = {
  CONTAINS: "contém",
  NOT_CONTAINS: "não contém",
  EQUALS: "é igual a",
  STARTS_WITH: "começa com",
  ENDS_WITH: "termina com",
  EXISTS: "existe",
  NOT_EXISTS: "não existe",
  IS_IMAGE: "é uma imagem",
  IS_PDF: "é PDF",
};
const ACTION_LABELS: Record<EmailRuleAction, string> = {
  IGNORE: "Ignorar e-mail",
  COMPLEMENTAR_CERTIFICATE: "Criar pedido de horas complementares",
  EXTENSION_PROJECT: "Criar projeto de extensão",
  EXTENSION_CERTIFICATE: "Anexar certificado a projeto existente",
  INTERNSHIP_INITIAL: "Criar pedido inicial de estágio",
  INTERNSHIP_EXTENSION: "Criar pedido de aditivo de estágio",
  INTERNSHIP_PARTIAL_REPORT: "Criar relatório parcial",
  INTERNSHIP_COMPLETION_TERM: "Criar termo de conclusão",
  INTERNSHIP_FINAL_REPORT: "Criar relatório final",
  INTERNSHIP_TERMINATION_TERM: "Criar termo de encerramento",
  AI_REQUEST: "Identificar pedido do aluno",
  AI_ADMIN_RESPONSE: "Identificar resposta do administrador",
};
const VALUELESS_OPERATORS = new Set<EmailRuleOperator>(["EXISTS", "NOT_EXISTS", "IS_IMAGE", "IS_PDF"]);

function id() {
  return crypto.randomUUID();
}
function newCondition(): EmailRuleCondition {
  return { kind: "condition", id: id(), field: "FROM", operator: "CONTAINS", value: "" };
}
function newGroup(): EmailRuleGroup {
  return { kind: "group", id: id(), logic: "AND", children: [newCondition()] };
}
function newRule(key: EmailRuleSetKey, index: number): EmailClassificationRule {
  return {
    id: id(),
    name: `Regra ${index + 1}`,
    enabled: true,
    when: newGroup(),
    action: EMAIL_RULE_ACTIONS_BY_SET[key][0],
  };
}
function operatorsFor(field: EmailRuleField): EmailRuleOperator[] {
  if (field === "ATTACHMENT") return ["EXISTS", "NOT_EXISTS"];
  if (field === "ATTACHMENT_MIME") return ["IS_IMAGE", "IS_PDF", "EQUALS", "CONTAINS"];
  return ["CONTAINS", "NOT_CONTAINS", "EQUALS", "STARTS_WITH", "ENDS_WITH"];
}

function ConditionNode({
  node,
  onChange,
  onRemove,
}: {
  node: EmailRuleCondition;
  onChange: (next: EmailRuleCondition) => void;
  onRemove: () => void;
}) {
  const operators = operatorsFor(node.field);
  return (
    <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
      <select aria-label="Campo da condição" className="h-10 rounded-md border bg-background px-3 text-sm" value={node.field} onChange={(event) => {
        const field = event.target.value as EmailRuleField;
        const operator = operatorsFor(field)[0];
        onChange({ ...node, field, operator, value: VALUELESS_OPERATORS.has(operator) ? "" : node.value });
      }}>
        {EMAIL_RULE_FIELDS.map((field) => <option key={field} value={field}>{FIELD_LABELS[field]}</option>)}
      </select>
      <select aria-label="Operador da condição" className="h-10 rounded-md border bg-background px-3 text-sm" value={node.operator} onChange={(event) => {
        const operator = event.target.value as EmailRuleOperator;
        onChange({ ...node, operator, value: VALUELESS_OPERATORS.has(operator) ? "" : node.value });
      }}>
        {operators.map((operator) => <option key={operator} value={operator}>{OPERATOR_LABELS[operator]}</option>)}
      </select>
      {VALUELESS_OPERATORS.has(node.operator) ? (
        <p className="flex items-center px-2 text-sm text-muted-foreground">
          {node.operator === "IS_IMAGE" ? "O anexo precisa ser uma imagem." : node.operator === "IS_PDF" ? "O anexo precisa ser PDF." : "Não precisa informar um valor."}
        </p>
      ) : (
        <Input aria-label="Valor da condição" value={node.value} maxLength={500} onChange={(event) => onChange({ ...node, value: event.target.value })} placeholder="Informe o valor" />
      )}
      <Button type="button" intent="tertiary" onClick={onRemove} aria-label="Remover condição">Remover</Button>
    </div>
  );
}

function GroupNode({
  node,
  onChange,
  onRemove,
  root = false,
}: {
  node: EmailRuleGroup;
  onChange: (next: EmailRuleGroup) => void;
  onRemove: () => void;
  root?: boolean;
}) {
  const changeChild = (childId: string, child: EmailRuleNode) => onChange({
    ...node,
    children: node.children.map((current) => current.id === childId ? child : current),
  });
  const dropChild = (childId: string) => {
    if (node.children.length <= 1) return;
    onChange({ ...node, children: node.children.filter((child) => child.id !== childId) });
  };

  return (
    <div className={root ? "space-y-2" : "space-y-2 rounded-md border-l-2 pl-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">Corresponde se</span>
        <select aria-label="Combinação das condições" className="h-9 rounded-md border bg-background px-2 text-sm" value={node.logic} onChange={(event) => onChange({ ...node, logic: event.target.value as "AND" | "OR" })}>
          <option value="AND">todas (E)</option>
          <option value="OR">qualquer uma (OU)</option>
        </select>
        <Button type="button" intent="tertiary" size="sm" onClick={() => onChange({ ...node, children: [...node.children, newCondition()] })}>Adicionar condição</Button>
        <Button type="button" intent="tertiary" size="sm" onClick={() => onChange({ ...node, children: [...node.children, newGroup()] })}>Adicionar grupo</Button>
        {!root ? <Button type="button" intent="tertiary" size="sm" onClick={onRemove}>Remover grupo</Button> : null}
      </div>
      {node.children.map((child) => child.kind === "condition" ? (
        <ConditionNode key={child.id} node={child} onChange={(next) => changeChild(child.id, next)} onRemove={() => dropChild(child.id)} />
      ) : (
        <GroupNode key={child.id} node={child} onChange={(next) => changeChild(child.id, next)} onRemove={() => dropChild(child.id)} />
      ))}
    </div>
  );
}

export function EmailRuleEditor({
  ruleSetKey,
  initialRules,
  onSave,
}: {
  ruleSetKey: EmailRuleSetKey;
  initialRules: EmailClassificationRule[];
  onSave: (rules: EmailClassificationRule[]) => Promise<unknown>;
}) {
  const [rules, setRules] = React.useState(initialRules);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setRules(initialRules), [initialRules]);
  const actions = EMAIL_RULE_ACTIONS_BY_SET[ruleSetKey];

  function updateRule(ruleId: string, update: (rule: EmailClassificationRule) => EmailClassificationRule) {
    setRules((current) => current.map((rule) => rule.id === ruleId ? update(rule) : rule));
  }
  async function save() {
    setSaving(true);
    try {
      await onSave(rules);
      toast.success("Regras salvas");
    } catch {
      toast.error("Não foi possível salvar as regras", { description: "Confira as condições e tente novamente." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <Card.Header>
        <Card.Title>Regras para e-mails</Card.Title>
        <p className="text-sm text-muted-foreground">A primeira regra correspondente é aplicada. Sem correspondência, o e-mail fica para revisão.</p>
      </Card.Header>
      <Card.Content className="space-y-4">
        {rules.map((rule, index) => (
          <section key={rule.id} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Nome da regra" className="max-w-xs" value={rule.name} onChange={(event) => updateRule(rule.id, (current) => ({ ...current, name: event.target.value }))} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rule.enabled} onChange={(event) => updateRule(rule.id, (current) => ({ ...current, enabled: event.target.checked }))} />Ativa</label>
              <label className="flex items-center gap-2 text-sm">Então
                <select className="h-9 rounded-md border bg-background px-2 text-sm" value={rule.action} onChange={(event) => updateRule(rule.id, (current) => ({ ...current, action: event.target.value as EmailRuleAction }))}>
                  {actions.map((action) => <option key={action} value={action}>{ACTION_LABELS[action]}</option>)}
                </select>
              </label>
              <div className="ml-auto flex gap-1">
                <Button type="button" intent="tertiary" size="sm" disabled={index === 0} onClick={() => setRules((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}>↑</Button>
                <Button type="button" intent="tertiary" size="sm" disabled={index === rules.length - 1} onClick={() => setRules((current) => { const next = [...current]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; })}>↓</Button>
                <Button type="button" intent="tertiary" size="sm" onClick={() => setRules((current) => current.filter((item) => item.id !== rule.id))}>Excluir</Button>
              </div>
            </div>
            <GroupNode node={rule.when} root onChange={(when) => updateRule(rule.id, (current) => ({ ...current, when }))} onRemove={() => undefined} />
          </section>
        ))}
        {rules.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma regra configurada. E-mails recebidos ficarão para revisão manual.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="button" intent="secondary" onClick={() => setRules((current) => [...current, newRule(ruleSetKey, current.length)])}>Adicionar regra</Button>
          <Button type="button" disabled={saving} onClick={() => void save()}>{saving ? "Salvando…" : "Salvar regras"}</Button>
        </div>
      </Card.Content>
    </Card>
  );
}
