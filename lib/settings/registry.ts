import { auditSetting, type AuditSetting } from "./definitions/audit";
import { hoursSetting, type HoursSetting } from "./definitions/hours";
import { inboxesSetting, type InboxesSetting } from "./definitions/mail-inboxes";
import { smtpSetting, type SmtpSetting } from "./definitions/mail-smtp";
import { templatesSetting, type TemplatesSetting } from "./definitions/mail-templates";
import type { SettingDefinition } from "./types";

/**
 * Todas as seções de configuração do sistema. Nova seção = nova entrada aqui
 * + definição em ./definitions + formulário em components/features/configuracoes.
 */
export type SettingValues = {
  "mail.smtp": SmtpSetting;
  "mail.inboxes": InboxesSetting;
  "mail.templates": TemplatesSetting;
  hours: HoursSetting;
  audit: AuditSetting;
};

export type SettingKey = keyof SettingValues;

export const SETTINGS: { [K in SettingKey]: SettingDefinition<SettingValues[K]> } = {
  "mail.smtp": smtpSetting,
  "mail.inboxes": inboxesSetting,
  "mail.templates": templatesSetting,
  hours: hoursSetting,
  audit: auditSetting,
};

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export function isSettingKey(value: string): value is SettingKey {
  return value in SETTINGS;
}
