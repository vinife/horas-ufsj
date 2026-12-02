"use server";

import { Queue } from "bullmq";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import { forbidden, unprocessable } from "@/lib/server/errors";
import { MAIL_INBOX_QUEUE } from "@/lib/email/queue-names";
import { redisConnection } from "@/lib/redis-connection";
import { getSetting } from "@/lib/settings/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  EMAIL_RULE_SET_KEYS,
  emailRuleSetSchema,
  type EmailRuleSetKey,
} from "@/lib/email/inbox/rules";
import {
  getMailClassificationRules,
  saveMailClassificationRules,
} from "@/lib/server/services/mail-classification";
import { audit, auditStandalone } from "@/lib/audit/audit";
import { parseOrThrow } from "@/lib/validators/parse";

const modalitySchema = z.enum(["COMPLEMENTAR", "EXTENSAO", "ESTAGIO"]);
const ruleKeySchema = z.enum(EMAIL_RULE_SET_KEYS);
const queue = new Queue<{ mailboxId: string; reviewEmailId?: string }>(MAIL_INBOX_QUEUE, { connection: redisConnection });
const permissions = {
  COMPLEMENTAR: "canManageComplementar",
  EXTENSAO: "canManageExtensao",
  ESTAGIO: "canManageEstagio",
} as const;

export async function getMailImportPanelAction(input: unknown) {
  return runAction("getMailImportPanelAction", async () => {
    const modality = parseOrThrow(modalitySchema, input);
    const { session } = await requireAdmin(permissions[modality]);
    const setting = await getSetting("mail.inboxes");
    const box = setting.boxes[modality];
    const reviewRows = await db.inboundEmail.findMany({
      where: { mailboxId: modality.toLowerCase(), status: "NEEDS_REVIEW" },
      orderBy: { receivedAt: "desc" },
      take: 50,
      select: {
        id: true,
        fromAddress: true,
        subject: true,
        textBody: true,
        reviewBodyOverride: true,
        reason: true,
        attachmentInfo: true,
        receivedAt: true,
      },
    });
    return {
      rules: await getMailClassificationRules(modality),
      reviewRows: reviewRows.map((row) => ({ ...row, receivedAt: row.receivedAt?.toISOString() ?? null })),
      importerEmail: box.importerEmail,
      signedInEmail: session.email?.toLowerCase() ?? null,
      canImport:
        Boolean(session.email) &&
        session.email?.trim().toLowerCase() === box.importerEmail.trim().toLowerCase() &&
        box.enabled,
      mailboxConfigured: box.enabled && Boolean(box.host && box.user && box.pass),
    };
  });
}

export async function saveMailReviewBodyAction(input: unknown) {
  return runAction("saveMailReviewBodyAction", async () => {
    const parsed = parseOrThrow(z.object({
      modality: modalitySchema,
      inboundEmailId: z.string().min(1).max(100),
      body: z.string().max(10_000),
    }), input);
    const { session } = await requireAdmin(permissions[parsed.modality]);
    const mailboxSetting = (await getSetting("mail.inboxes")).boxes[parsed.modality];
    if (session.email?.trim().toLowerCase() !== mailboxSetting.importerEmail.trim().toLowerCase()) {
      throw forbidden("Entre no sistema com a conta autorizada para revisar esta aba.");
    }
    const record = await db.inboundEmail.findUnique({
      where: { id: parsed.inboundEmailId },
      select: { id: true, mailboxId: true, status: true },
    });
    if (!record || record.mailboxId !== parsed.modality.toLowerCase() || record.status !== "NEEDS_REVIEW") {
      throw unprocessable("Este e-mail não está mais aguardando revisão.");
    }
    await db.$transaction(async (tx) => {
      await tx.inboundEmail.update({ where: { id: record.id }, data: { reviewBodyOverride: parsed.body } });
      await audit(tx, {
        action: "mail.inbound.review.update",
        entityType: "InboundEmail",
        entityId: record.id,
        metadata: { mailbox: record.mailboxId, bodyCorrected: true },
      });
    });
    return { saved: true };
  });
}

export async function getMailRuleSetAction(input: unknown) {
  return runAction("getMailRuleSetAction", async () => {
    const key = parseOrThrow(ruleKeySchema, input);
    return getMailClassificationRules(key);
  });
}

export async function saveMailImportRulesAction(input: unknown) {
  return runAction("saveMailImportRulesAction", async () => {
    const parsed = parseOrThrow(z.object({ key: ruleKeySchema, rules: emailRuleSetSchema }), input);
    return saveMailClassificationRules(parsed.key as EmailRuleSetKey, parsed.rules);
  });
}

export async function requestMailImportAction(input: unknown) {
  return runAction("requestMailImportAction", async () => {
    const modality = parseOrThrow(modalitySchema, input);
    const { session } = await requireAdmin(permissions[modality]);
    const box = (await getSetting("mail.inboxes")).boxes[modality];
    if (!box.enabled || !box.host || !box.user || !box.pass) {
      throw unprocessable("Configure e habilite a caixa de entrada antes de importar.");
    }
    if (!session.email || session.email.trim().toLowerCase() !== box.importerEmail.trim().toLowerCase()) {
      throw forbidden("Entre no sistema com a conta autorizada para importar nesta aba.");
    }
    const job = await queue.add(
      "poll",
      { mailboxId: modality.toLowerCase() },
      { jobId: `manual-${crypto.randomUUID()}`, removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
    );
    await auditStandalone({
      action: "mail.inbox.import.request",
      entityType: "MailInbox",
      entityId: modality.toLowerCase(),
      metadata: { modality, jobId: job.id },
    });
    return { jobId: job.id };
  });
}

export async function reprocessReviewedEmailAction(input: unknown) {
  return runAction("reprocessReviewedEmailAction", async () => {
    const parsed = parseOrThrow(z.object({ modality: modalitySchema, inboundEmailId: z.string().min(1).max(100) }), input);
    const { session } = await requireAdmin(permissions[parsed.modality]);
    const box = (await getSetting("mail.inboxes")).boxes[parsed.modality];
    if (!box.enabled || !box.host || !box.user || !box.pass) {
      throw unprocessable("Configure e habilite esta caixa antes de reprocessar.");
    }
    if (session.email?.trim().toLowerCase() !== box.importerEmail.trim().toLowerCase()) {
      throw forbidden("Entre no sistema com a conta autorizada para importar nesta aba.");
    }
    const record = await db.inboundEmail.findUnique({
      where: { id: parsed.inboundEmailId },
      select: { id: true, mailboxId: true, status: true },
    });
    if (!record || record.mailboxId !== parsed.modality.toLowerCase() || record.status !== "NEEDS_REVIEW") {
      throw unprocessable("Este e-mail não está mais aguardando revisão.");
    }
    const job = await queue.add(
      "poll",
      { mailboxId: record.mailboxId, reviewEmailId: record.id },
      { jobId: `review-${crypto.randomUUID()}`, removeOnComplete: { count: 100 }, removeOnFail: { count: 500 } },
    );
    await auditStandalone({
      action: "mail.inbox.review.retry",
      entityType: "InboundEmail",
      entityId: record.id,
      metadata: { mailbox: record.mailboxId, jobId: job.id },
    });
    return { jobId: job.id };
  });
}

export async function getMailImportJobAction(input: unknown) {
  return runAction("getMailImportJobAction", async () => {
    const parsed = parseOrThrow(z.object({ modality: modalitySchema, jobId: z.string().min(1).max(150) }), input);
    const { session } = await requireAdmin(permissions[parsed.modality]);
    const box = (await getSetting("mail.inboxes")).boxes[parsed.modality];
    if (session.email?.trim().toLowerCase() !== box.importerEmail.trim().toLowerCase()) {
      throw forbidden("Entre no sistema com a conta autorizada para importar nesta aba.");
    }
    const job = await queue.getJob(parsed.jobId);
    if (!job) return { state: "missing" as const };
    const state = await job.getState();
    return {
      state: state as "waiting" | "active" | "completed" | "failed" | "delayed" | "paused",
      result: job.returnvalue ?? null,
      error: job.failedReason ?? null,
    };
  });
}
