/**
 * CSV da exportação da auditoria (RFC 4180, separador ";" e BOM para abrir
 * direto no Excel em pt-BR). Células que começam com = + - @ ganham um
 * apóstrofo na frente, para a planilha não executar fórmulas (CSV injection).
 */

export const AUDIT_CSV_COLUMNS = [
  ["seq", "Sequência"],
  ["occurredAt", "Data (America/Sao_Paulo)"],
  ["actorType", "Tipo de autor"],
  ["actorLabel", "Autor"],
  ["actorId", "Id do autor"],
  ["action", "Ação"],
  ["entityType", "Tipo do registro"],
  ["entityId", "Id do registro"],
  ["outcome", "Resultado"],
  ["changes", "Alterações"],
  ["metadata", "Detalhes"],
  ["ip", "IP"],
  ["userAgent", "Navegador"],
  ["requestId", "Id da requisição"],
  ["hash", "Hash"],
] as const;

export type AuditCsvKey = (typeof AUDIT_CSV_COLUMNS)[number][0];

const dateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "string" ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function auditCsvHeader() {
  return `﻿${AUDIT_CSV_COLUMNS.map(([, label]) => csvCell(label)).join(";")}\r\n`;
}

export function auditCsvRow(entry: Record<AuditCsvKey, unknown>) {
  return `${AUDIT_CSV_COLUMNS.map(([key]) =>
    csvCell(key === "occurredAt" && typeof entry[key] === "string" ? dateTime.format(new Date(entry[key] as string)) : entry[key]),
  ).join(";")}\r\n`;
}
