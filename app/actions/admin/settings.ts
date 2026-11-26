"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import { getSystemStatus, type SystemStatus } from "@/lib/server/data/system-status";
import { requestManualBackup } from "@/lib/server/services/backup";
import {
  getMailStatus,
  type MailStatus,
} from "@/lib/server/data/settings";
import { unprocessable } from "@/lib/server/errors";
import {
  getConnectionTestResult,
  retryFailedJobs,
  startConnectionTest,
  type ConnectionTestState,
} from "@/lib/server/services/settings";
import {
  connectionTestIdSchema,
  connectionTestSchema,
  retryFailedSchema,
  saveSettingSchema,
  settingKeySchema,
} from "@/lib/schemas/settings.schema";
import { hasEncryptionKey } from "@/lib/settings/crypto";
import { SETTINGS, type SettingKey, type SettingValues } from "@/lib/settings/registry";
import { getSettingForClient, saveSetting } from "@/lib/settings/server";
import type { SettingClientView } from "@/lib/settings/types";
import { parseOrThrow } from "@/lib/validators/parse";

/**
 * Configurações do sistema. Só para admins com permissão de gerenciar
 * usuários. Segredos nunca voltam ao navegador (veja toClientValue).
 */
const PERMISSION = "canManageUsers" as const;

export type SettingsPayload<K extends SettingKey> = SettingClientView<SettingValues[K]> & {
  encryptionReady: boolean;
};

export async function getSettingsAction<K extends SettingKey>(
  key: K,
): Promise<ActionResult<SettingsPayload<K>>> {
  return runAction("getSettingsAction", async () => {
    await requireAdmin(PERMISSION);
    const validKey = parseOrThrow(settingKeySchema, key, "Configuração desconhecida.") as K;
    return { ...(await getSettingForClient(validKey)), encryptionReady: hasEncryptionKey() };
  });
}

export async function saveSettingsAction<K extends SettingKey>(input: {
  key: K;
  value: SettingValues[K];
  expectedVersion: number;
  clearSecrets?: string[];
}): Promise<ActionResult<SettingsPayload<K>>> {
  return runAction("saveSettingsAction", async () => {
    const { session, admin } = await requireAdmin(PERMISSION);
    const envelope = parseOrThrow(saveSettingSchema, input);
    const key = envelope.key as K;
    const definition = SETTINGS[key];
    const value = parseOrThrow(definition.schema, envelope.value, "Confira os campos destacados.");
    const unknownSecret = envelope.clearSecrets.find((path) => !definition.secretFields.includes(path));
    if (unknownSecret) throw unprocessable("Campo secreto desconhecido.");

    await saveSetting(key, value as SettingValues[K], {
      admin: { id: admin.id, name: session.name ?? session.email ?? null },
      expectedVersion: envelope.expectedVersion,
      clearSecrets: envelope.clearSecrets,
    });
    return { ...(await getSettingForClient(key)), encryptionReady: hasEncryptionKey() };
  });
}

export async function startConnectionTestAction(input: unknown): Promise<ActionResult<{ jobId: string }>> {
  return runAction("startConnectionTestAction", async () => {
    await requireAdmin(PERMISSION);
    const test = parseOrThrow(connectionTestSchema, input);
    if (test.kind === "smtp") {
      const value = parseOrThrow(SETTINGS["mail.smtp"].schema, test.value, "Confira os campos destacados.");
      return startConnectionTest({ kind: "smtp", value });
    }
    const value = parseOrThrow(SETTINGS["mail.inboxes"].schema, test.value, "Confira os campos destacados.");
    return startConnectionTest({ kind: "inbox", modality: test.modality, value });
  });
}

export async function getConnectionTestResultAction(jobId: string): Promise<ActionResult<ConnectionTestState>> {
  return runAction("getConnectionTestResultAction", async () => {
    await requireAdmin(PERMISSION);
    return getConnectionTestResult(parseOrThrow(connectionTestIdSchema, jobId));
  });
}

export async function getMailStatusAction(): Promise<ActionResult<MailStatus>> {
  return runAction("getMailStatusAction", async () => {
    await requireAdmin(PERMISSION);
    return getMailStatus();
  });
}

export async function retryFailedMailJobsAction(input: unknown): Promise<ActionResult<{ retried: number }>> {
  return runAction("retryFailedMailJobsAction", async () => {
    await requireAdmin(PERMISSION);
    const { queue } = parseOrThrow(retryFailedSchema, input);
    return retryFailedJobs(queue);
  });
}

export async function getSystemStatusAction(): Promise<ActionResult<SystemStatus>> {
  return runAction("getSystemStatusAction", async () => {
    await requireAdmin(PERMISSION);
    return getSystemStatus();
  });
}

export async function runBackupNowAction(): Promise<ActionResult<{ jobId: string }>> {
  return runAction("runBackupNowAction", async () => {
    const { session, admin } = await requireAdmin(PERMISSION);
    return requestManualBackup({ id: admin.id, label: session.name ?? session.email ?? admin.id });
  });
}
