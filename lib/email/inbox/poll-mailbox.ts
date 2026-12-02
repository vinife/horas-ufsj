import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit/audit";
import { db } from "@/lib/db";
import { enqueueCertificate } from "@/lib/queue";
import { getRedis } from "@/lib/redis";
import { DomainError } from "@/lib/server/errors";
import { createComplementarCertificate } from "@/lib/server/services/uploads";
import { enqueueCertificateOrFlag } from "@/lib/server/services/uploads";
import { assertCanUploadExtensionCertificate, createExtensionProject, uploadExtensionCertificate } from "@/lib/server/services/extensions";
import { createInternship, findInternshipForDocumentUpload, resubmitInternship, uploadInternshipDocument } from "@/lib/server/services/internships";
import { extensionProjectFormSchema } from "@/lib/schemas/extension.schema";
import type { SessionPayload } from "@/lib/session";
import type { InternshipDocumentKind } from "@prisma/client";
import { classifyEmail, type EmailRuleAction, type EmailRuleMessage } from "./rules";
import type { MailboxConfig } from "../config";
import { createLogger } from "../logger";
import { recordInboxRun } from "../status";
import { connectImap, disconnectImap } from "./imap-client";
import {
  processMessage,
  idempotencyKey,
  type InboxDeps,
  type InboundRecord,
  type ProcessOutcome,
} from "./process-message";

const log = createLogger("MailInbox");

/** Limite por execução para não segurar a caixa por muito tempo. */
const MAX_MESSAGES_PER_RUN = 50;
const LOCK_TTL_MS = 10 * 60 * 1000;

const recordSelect = {
  id: true,
  status: true,
  attempts: true,
  certificateIds: true,
  createdRecordIds: true,
} as const;

/** Implementação real das dependências (Prisma, Drive, BullMQ). */
function createDeps(mailbox: MailboxConfig, markSeen: (uid: number) => Promise<void>): InboxDeps {
  return {
    log,
    markSeen,
    store: {
      find: (mailboxId, messageId) =>
        db.inboundEmail.findUnique({
          where: { mailboxId_messageId: { mailboxId, messageId } },
          select: recordSelect,
        }) as Promise<InboundRecord | null>,
      create: ({ record, ...data }) =>
        db.inboundEmail.create({
          data: {
            ...data,
            ...record,
            ...(record.attachmentInfo === null
              ? { attachmentInfo: Prisma.DbNull }
              : record.attachmentInfo
                ? { attachmentInfo: record.attachmentInfo as Prisma.InputJsonValue }
                : {}),
          } as Prisma.InboundEmailUncheckedCreateInput,
          select: recordSelect,
        }) as Promise<InboundRecord>,
      update: async (id, data) => {
        // Estados finais (ENQUEUED/REJECTED/FAILED) entram na auditoria, na
        // mesma transação: só ids, remetente e assunto — nunca o corpo.
        if (!data.status || data.status === "PROCESSING") {
          await db.inboundEmail.update({
            where: { id },
            data: {
              ...data,
              ...(data.attachmentInfo === null
                ? { attachmentInfo: Prisma.DbNull }
                : data.attachmentInfo
                  ? { attachmentInfo: data.attachmentInfo as Prisma.InputJsonValue }
                  : {}),
            } as Prisma.InboundEmailUncheckedUpdateInput,
          });
          return;
        }
        await db.$transaction(async (tx) => {
          const updated = await tx.inboundEmail.update({
            where: { id },
            data: {
              ...data,
              ...(data.attachmentInfo === null
                ? { attachmentInfo: Prisma.DbNull }
                : data.attachmentInfo
                  ? { attachmentInfo: data.attachmentInfo as Prisma.InputJsonValue }
                  : {}),
            } as Prisma.InboundEmailUncheckedUpdateInput,
            select: { id: true, mailboxId: true, fromAddress: true, subject: true, status: true, certificateIds: true, attempts: true },
          });
          await audit(tx, {
            action: "mail.inbound.processed",
            entityType: "InboundEmail",
            entityId: updated.id,
            outcome: updated.status === "FAILED" ? "error" : "success",
            metadata: {
              mailbox: updated.mailboxId,
              from: updated.fromAddress,
              subject: updated.subject,
              status: updated.status,
              certificateIds: updated.certificateIds,
              attempts: updated.attempts,
            },
          });
        });
      },
    },
    findStudentByEmail: (email) =>
      db.user.findFirst({
        where: {
          email: { equals: email, mode: "insensitive" },
          role: "STUDENT",
          accessStatus: "APPROVED",
        },
        select: { id: true, name: true, email: true },
      }),
    createCertificate: async (input) => {
      try {
        const created = await createComplementarCertificate({
          ...input,
          source: "EMAIL",
        });
        return { ok: true, id: created.id };
      } catch (error) {
        // Regra de negócio (ex.: limite atingido) = recusa, não erro temporário
        if (error instanceof DomainError && error.status < 500) {
          return { ok: false, reason: error.message };
        }
        throw error;
      }
    },
    classifyEmail: async (message: EmailRuleMessage) => {
      const row = await db.mailClassificationRuleSet.findUnique({
        where: { key: mailbox.modality },
        select: { rules: true },
      });
      return Array.isArray(row?.rules)
        ? classifyEmail(row.rules as never, message)?.action ?? null
        : null;
    },
    createEmailRecord: (input) => createEmailRecord(mailbox, input),
    enqueueCertificate,
  };
}

function syntheticStudentSession(student: { id: string; name: string | null; email: string }): SessionPayload {
  return {
    sub: student.id,
    name: student.name ?? undefined,
    email: student.email,
    provider: "institucional",
    role: "student",
  };
}

function labeledProjectFields(body: string) {
  const fields: Record<string, string> = {};
  const aliases: Record<string, string> = {
    titulo: "title",
    coordenador: "coordinatorName",
    "e-mail do coordenador": "coordinatorEmail",
    "email do coordenador": "coordinatorEmail",
    instituicao: "coordinatorInstitution",
    instituição: "coordinatorInstitution",
    "plano de trabalho": "workPlan",
  };
  let current: string | null = null;
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(/^\s*([^:]{2,50})\s*:\s*(.*)$/);
    const key = match?.[1]?.trim().toLocaleLowerCase();
    if (key && aliases[key]) {
      current = aliases[key];
      fields[current] = match?.[2]?.trim() ?? "";
    } else if (current && line.trim()) {
      fields[current] = `${fields[current]}\n${line.trim()}`.trim();
    }
  }
  return fields;
}

async function createEmailRecord(
  mailbox: MailboxConfig,
  input: {
    action: EmailRuleAction;
    student: { id: string; name: string | null; email: string };
    subject: string;
    body: string;
    file?: { fileName: string; mimeType: string; buffer: Buffer };
  },
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const session = syntheticStudentSession(input.student);
  const file = input.file
    ? new File([new Uint8Array(input.file.buffer)], input.file.fileName, { type: input.file.mimeType })
    : null;
  try {
    switch (input.action) {
      case "COMPLEMENTAR_CERTIFICATE": {
        if (!file) return { ok: false, reason: "O pedido de horas complementares exige um anexo." };
        const created = await createComplementarCertificate({
          userId: input.student.id,
          folderName: input.student.name ?? input.student.email.split("@")[0],
          title: file.name.replace(/\.[^.]+$/, "") || input.subject || "Certificado",
          fileName: file.name,
          mimeType: file.type,
          buffer: Buffer.from(await file.arrayBuffer()),
          source: "EMAIL",
        });
        await enqueueCertificateOrFlag(created.id);
        return { ok: true, id: created.id };
      }
      case "EXTENSION_PROJECT": {
        const parsed = extensionProjectFormSchema.safeParse(labeledProjectFields(input.body));
        if (!parsed.success) return { ok: false, reason: "O e-mail precisa conter Título, Coordenador, E-mail do coordenador, Instituição e Plano de trabalho." };
        const project = await createExtensionProject(session, parsed.data);
        return { ok: true, id: project.id };
      }
      case "EXTENSION_CERTIFICATE": {
        if (!file) return { ok: false, reason: "O certificado de extensão precisa estar anexado." };
        const projects = await db.extensionProject.findMany({
          where: {
            userId: input.student.id,
            status: "ACTIVE",
            OR: [{ certificate: { is: null } }, { certificate: { is: { status: "REJECTED" } } }],
          },
          select: { id: true },
          take: 2,
        });
        if (projects.length !== 1) return { ok: false, reason: "Não foi possível identificar um único projeto ativo para vincular o certificado." };
        const project = await assertCanUploadExtensionCertificate(input.student.id, projects[0].id);
        const updatedProject = await uploadExtensionCertificate(session, project, file);
        if (!updatedProject.certificate?.id) return { ok: false, reason: "O certificado não foi vinculado ao projeto." };
        return { ok: true, id: updatedProject.certificate.id };
      }
      case "INTERNSHIP_INITIAL": {
        if (!file) return { ok: false, reason: "O pedido inicial de estágio precisa conter o termo de compromisso." };
        const internship = await createInternship(session, file);
        return { ok: true, id: internship.id };
      }
      case "INTERNSHIP_EXTENSION": {
        if (!file) return { ok: false, reason: "O pedido de aditivo precisa conter o documento anexado." };
        const internship = await resubmitInternship(session, file);
        return { ok: true, id: internship.id };
      }
      case "INTERNSHIP_PARTIAL_REPORT":
      case "INTERNSHIP_COMPLETION_TERM":
      case "INTERNSHIP_FINAL_REPORT":
      case "INTERNSHIP_TERMINATION_TERM": {
        if (!file) return { ok: false, reason: "O documento de estágio precisa estar anexado." };
        const kind = {
          INTERNSHIP_PARTIAL_REPORT: "PARTIAL_REPORT",
          INTERNSHIP_COMPLETION_TERM: "COMPLETION_TERM",
          INTERNSHIP_FINAL_REPORT: "FINAL_REPORT",
          INTERNSHIP_TERMINATION_TERM: "TERMINATION_TERM",
        }[input.action] as InternshipDocumentKind;
        const internship = await findInternshipForDocumentUpload(input.student.id);
        const document = await uploadInternshipDocument(session, internship, kind, file);
        return { ok: true, id: document.id };
      }
      default:
        return { ok: false, reason: `Ação ${input.action} não é aceita na caixa ${mailbox.modality}.` };
    }
  } catch (error) {
    if (error instanceof DomainError && error.status < 500) return { ok: false, reason: error.message };
    throw error;
  }
}

/** Garante uma única leitura por caixa por vez, mesmo com várias réplicas. */
async function withMailboxLock<T>(mailboxId: string, run: () => Promise<T>) {
  const redis = await getRedis();
  const key = `mail:inbox-lock:${mailboxId}`;
  const token = randomUUID();
  const acquired = await redis.set(key, token, { NX: true, PX: LOCK_TTL_MS });
  if (!acquired) return null;
  try {
    return await run();
  } finally {
    // Só libera se o lock ainda for nosso.
    await redis
      .eval(
        'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
        { keys: [key], arguments: [token] },
      )
      .catch(() => undefined);
  }
}

export type PollSummary = Record<ProcessOutcome, number> & { total: number };

export async function reprocessReviewedEmail(mailbox: MailboxConfig, inboundEmailId: string) {
  const record = await db.inboundEmail.findUnique({
    where: { id: inboundEmailId },
    select: { id: true, mailboxId: true, uid: true, uidValidity: true, status: true },
  });
  if (!record || record.mailboxId !== mailbox.id || record.status !== "NEEDS_REVIEW") {
    throw new DomainError("O e-mail não está mais aguardando revisão.", 409);
  }

  const client = await connectImap(mailbox);
  try {
    const lock = await client.getMailboxLock(mailbox.folder);
    try {
      const currentUidValidity = typeof client.mailbox === "object"
        ? client.mailbox.uidValidity
        : BigInt(0);
      if (currentUidValidity !== record.uidValidity) {
        throw new DomainError("A caixa foi reorganizada; o e-mail não pode ser recuperado pelo identificador salvo.", 409);
      }
      await client.messageFlagsRemove(String(record.uid), ["\\Seen"], { uid: true });
      await db.inboundEmail.update({ where: { id: record.id }, data: { status: "PROCESSING" } });
    } finally {
      lock.release();
    }
  } finally {
    await disconnectImap(client);
  }
  return pollMailbox(mailbox);
}

export async function pollMailbox(mailbox: MailboxConfig): Promise<PollSummary | null> {
  try {
    const result = await pollMailboxOnce(mailbox);
    if (result) await recordInboxRun(mailbox.id, { summary: result });
    return result;
  } catch (error) {
    await recordInboxRun(mailbox.id, { error });
    throw error;
  }
}

async function pollMailboxOnce(mailbox: MailboxConfig): Promise<PollSummary | null> {
  const result = await withMailboxLock(mailbox.id, async () => {
    const summary: PollSummary = {
      total: 0,
      skipped: 0,
      enqueued: 0,
      rejected: 0,
      failed: 0,
      review: 0,
      "gave-up": 0,
    };
    const client = await connectImap(mailbox);
    try {
      const lock = await client.getMailboxLock(mailbox.folder);
      try {
        const uidValidity = client.mailbox ? client.mailbox.uidValidity : BigInt(0);
        const uids = (await client.search({ seen: false }, { uid: true })) || [];
        const deps = createDeps(mailbox, async (uid) => {
          await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
        });

        for (const uid of uids.slice(0, MAX_MESSAGES_PER_RUN)) {
          summary.total += 1;
          // Erro em um e-mail nunca interrompe os demais.
          try {
            const head = await client.fetchOne(
              String(uid),
              { envelope: true },
              { uid: true },
            );
            const incoming = {
              uid,
              uidValidity,
              messageId: head ? head.envelope?.messageId : null,
              loadSource: async () => {
                const full = await client.fetchOne(String(uid), { source: true }, { uid: true });
                if (!full || !full.source) throw new Error("Não foi possível baixar o e-mail.");
                return full.source;
              },
            };
            const stableMessageId = idempotencyKey(mailbox, incoming);
            const storedReview = await db.inboundEmail.findUnique({
              where: { mailboxId_messageId: { mailboxId: mailbox.id, messageId: stableMessageId } },
              select: { reviewBodyOverride: true },
            });
            const outcome = await processMessage(
              mailbox,
              { ...incoming, bodyOverride: storedReview?.reviewBodyOverride },
              deps,
            );
            summary[outcome] += 1;
          } catch (error) {
            summary.failed += 1;
            log.error("Erro inesperado no e-mail", {
              mailbox: mailbox.id,
              uid,
              error,
            });
          }
        }
      } finally {
        lock.release();
      }
    } finally {
      await disconnectImap(client);
    }
    return summary;
  });

  if (result === null) {
    log.info("Leitura já em andamento; execução ignorada", { mailbox: mailbox.id });
  } else if (result.total > 0) {
    log.info("Leitura concluída", { mailbox: mailbox.id, ...result });
  }
  return result;
}
