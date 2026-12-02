import { simpleParser, type Attachment } from "mailparser";
import {
  acceptedMimeTypes,
  MAX_UPLOAD_SIZE_BYTES,
} from "@/lib/schemas/upload.schema";
import type { MailboxConfig } from "../config";
import type { Logger } from "../logger";
import { isSenderAuthenticated } from "./sender-auth";
import type { EmailRuleAction, EmailRuleMessage } from "./rules";

/**
 * Transforma um e-mail recebido na caixa de horas complementares em
 * certificados (um por anexo válido) e enfileira cada um para a IA.
 *
 * Lógica pura: banco, Drive, fila e IMAP chegam por `deps`, para os testes
 * não precisarem de rede. A orquestração da caixa fica em poll-mailbox.ts.
 */

/** Depois disso o e-mail fica FAILED e é marcado como lido (não volta mais). */
export const MAX_INBOUND_ATTEMPTS = 5;
const MAX_TEXT_BODY_CHARS = 10_000;
const MAX_REASON_CHARS = 1_000;

export type InboundStatus = "PROCESSING" | "ENQUEUED" | "REJECTED" | "FAILED" | "NEEDS_REVIEW";

export type InboundRecord = {
  id: string;
  status: InboundStatus;
  attempts: number;
  certificateIds: string[];
  createdRecordIds?: string[];
};

export type InboundRecordData = {
  fromAddress: string;
  subject: string | null;
  textBody: string | null;
  receivedAt: Date | null;
  userId?: string | null;
  ruleAction?: string | null;
  attachmentInfo?: { fileName: string; mimeType: string }[] | null;
  reviewBodyOverride?: string | null;
};

export type CreateCertificateResult =
  | { ok: true; id: string }
  /** Recusa esperada (ex.: limite de horas atingido) */
  | { ok: false; reason: string };

export type InboxDeps = {
  store: {
    find(mailboxId: string, messageId: string): Promise<InboundRecord | null>;
    create(data: {
      mailboxId: string;
      modality: MailboxConfig["modality"];
      messageId: string;
      uid: number;
      uidValidity: bigint;
      attempts: number;
      record: InboundRecordData;
    }): Promise<InboundRecord>;
    update(
      id: string,
      data: Partial<InboundRecordData> & {
        status?: InboundStatus;
        reason?: string | null;
        attempts?: number;
        certificateIds?: string[];
        createdRecordIds?: string[];
        ruleAction?: string | null;
        attachmentInfo?: { fileName: string; mimeType: string }[] | null;
        reviewBodyOverride?: string | null;
        processedAt?: Date | null;
        uid?: number;
        uidValidity?: bigint;
      },
    ): Promise<void>;
  };
  findStudentByEmail(
    email: string,
  ): Promise<{ id: string; name: string | null; email: string } | null>;
  createCertificate(input: {
    userId: string;
    folderName: string;
    title: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<CreateCertificateResult>;
  classifyEmail?(message: EmailRuleMessage): Promise<EmailRuleAction | null>;
  createEmailRecord?(input: {
    action: EmailRuleAction;
    student: { id: string; name: string | null; email: string };
    subject: string;
    body: string;
    file?: { fileName: string; mimeType: string; buffer: Buffer };
  }): Promise<CreateCertificateResult>;
  enqueueCertificate(certificateId: string): Promise<boolean>;
  markSeen(uid: number): Promise<void>;
  log: Logger;
};

export type IncomingMessage = {
  uid: number;
  uidValidity: bigint;
  /** Message-ID do envelope (pode faltar) */
  messageId?: string | null;
  /** Texto corrigido pelo administrador durante a revisão manual. */
  bodyOverride?: string | null;
  /** Baixa o e-mail completo (RFC 822) só se ainda não foi processado */
  loadSource(): Promise<Buffer>;
};

export type ProcessOutcome =
  | "skipped"
  | "enqueued"
  | "rejected"
  | "failed"
  | "review"
  | "gave-up";

const TERMINAL: InboundStatus[] = ["ENQUEUED", "REJECTED", "NEEDS_REVIEW"];
const ACCEPTED_MIME = new Set<string>(acceptedMimeTypes);

export function idempotencyKey(mailbox: MailboxConfig, message: IncomingMessage) {
  const messageId = message.messageId?.trim();
  return messageId || `${message.uidValidity}:${message.uid}@${mailbox.id}`;
}

function truncate(text: string | null | undefined, max: number) {
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function stripExtension(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

/** Anexos válidos na mesma regra do envio pela tela (tipo e tamanho). */
export function splitAttachments(attachments: Attachment[]) {
  const valid: Attachment[] = [];
  const invalid: string[] = [];
  for (const attachment of attachments) {
    // Imagens embutidas na assinatura (inline sem nome) não contam.
    if (attachment.related && !attachment.filename) continue;
    const name = attachment.filename ?? "sem nome";
    if (!ACCEPTED_MIME.has(attachment.contentType)) {
      invalid.push(`${name} (formato não aceito)`);
    } else if (attachment.size > MAX_UPLOAD_SIZE_BYTES) {
      invalid.push(`${name} (maior que ${MAX_UPLOAD_SIZE_BYTES / 1_000_000} MB)`);
    } else {
      valid.push(attachment);
    }
  }
  return { valid, invalid };
}

export async function processMessage(
  mailbox: MailboxConfig,
  message: IncomingMessage,
  deps: InboxDeps,
): Promise<ProcessOutcome> {
  const { store, log } = deps;
  const messageId = idempotencyKey(mailbox, message);
  const ctx = { mailbox: mailbox.id, uid: message.uid };

  let record = await store.find(mailbox.id, messageId);

  if (record && TERMINAL.includes(record.status)) {
    // Já processado (ex.: caiu antes de marcar como lido): só marca.
    await deps.markSeen(message.uid);
    return "skipped";
  }
  if (record && record.attempts >= MAX_INBOUND_ATTEMPTS) {
    await deps.markSeen(message.uid);
    log.warn("E-mail abandonado após várias tentativas", ctx);
    return "gave-up";
  }

  try {
    const parsed = await simpleParser(await message.loadSource());
    const fromAddress =
      parsed.from?.value[0]?.address?.trim().toLowerCase() ?? "";
    const data: InboundRecordData = {
      fromAddress,
      subject: truncate(parsed.subject, 500),
      textBody: truncate(parsed.text, MAX_TEXT_BODY_CHARS),
      receivedAt: parsed.date ?? null,
    };

    if (record) {
      await store.update(record.id, {
        ...data,
        status: "PROCESSING",
        attempts: record.attempts + 1,
        uid: message.uid,
        uidValidity: message.uidValidity,
      });
      record = { ...record, attempts: record.attempts + 1 };
    } else {
      record = await store.create({
        mailboxId: mailbox.id,
        modality: mailbox.modality,
        messageId,
        uid: message.uid,
        uidValidity: message.uidValidity,
        attempts: 1,
        record: data,
      });
    }
    const recordId = record.id;

    const reject = async (reason: string, userId?: string) => {
      await store.update(recordId, {
        status: "REJECTED",
        reason: truncate(reason, MAX_REASON_CHARS),
        userId: userId ?? null,
        processedAt: new Date(),
      });
      await deps.markSeen(message.uid);
      log.info("E-mail recusado", { ...ctx, reason });
      return "rejected" as const;
    };
    const requestReview = async (
      reason: string,
      ruleAction?: string | null,
      attachments?: { fileName: string; mimeType: string }[],
    ) => {
      await store.update(recordId, {
        status: "NEEDS_REVIEW",
        reason: truncate(reason, MAX_REASON_CHARS),
        ruleAction: ruleAction ?? null,
        attachmentInfo: attachments,
        processedAt: new Date(),
      });
      await deps.markSeen(message.uid);
      log.info("E-mail aguardando revisão", { ...ctx, reason });
      return "review" as const;
    };

    // O From é forjável: só confia nele se o nosso servidor de entrada
    // atestou DMARC/DKIM alinhado ao domínio do remetente.
    if (
      mailbox.requireSenderAuth &&
      !isSenderAuthenticated(parsed.headerLines, fromAddress, mailbox.authservId)
    ) {
      return reject(
        "Remetente não autenticado (DKIM/DMARC): não é possível confirmar quem enviou.",
      );
    }

    const student = fromAddress
      ? await deps.findStudentByEmail(fromAddress)
      : null;
    const { valid, invalid } = splitAttachments(parsed.attachments);
    const bodyText = message.bodyOverride ?? parsed.text ?? "";
    const attachmentInfo = parsed.attachments
      .filter((attachment) => !(attachment.related && !attachment.filename))
      .map((attachment) => ({ fileName: attachment.filename ?? "sem nome", mimeType: attachment.contentType }));
    const ruleMessage: EmailRuleMessage = {
      from: fromAddress,
      to: (Array.isArray(parsed.to) ? parsed.to : parsed.to ? [parsed.to] : [])
        .flatMap((recipient) => recipient.value)
        .map((item) => item.address ?? "")
        .join(", "),
      subject: parsed.subject ?? "",
      body: bodyText,
      attachments: attachmentInfo,
    };
    const action = deps.classifyEmail
      ? await deps.classifyEmail(ruleMessage)
      : "COMPLEMENTAR_CERTIFICATE";

    if (action === "IGNORE") return reject("E-mail ignorado por uma regra de classificação.");

    if (!action) {
      return requestReview("Nenhuma regra de e-mail correspondeu a esta mensagem.", null, attachmentInfo);
    }

    if (!student) {
      return requestReview("Remetente não cadastrado como aluno aprovado no Horas UFSJ.", action, attachmentInfo);
    }

    if (action === "EXTENSION_PROJECT") {
      const result = deps.createEmailRecord
        ? await deps.createEmailRecord({ action, student, subject: parsed.subject ?? "", body: bodyText })
        : { ok: false as const, reason: "Ação de e-mail indisponível." };
      if (!result.ok) {
        await store.update(recordId, {
          status: "NEEDS_REVIEW",
          reason: result.reason,
          attachmentInfo,
          ruleAction: action,
          processedAt: new Date(),
        });
        await deps.markSeen(message.uid);
        return "review";
      }
      const createdRecordIds = [...(record.createdRecordIds ?? []), result.id];
      await store.update(recordId, { createdRecordIds, ruleAction: action, userId: student.id });
      await store.update(recordId, { status: "ENQUEUED", processedAt: new Date() });
      await deps.markSeen(message.uid);
      log.info("Pedido criado a partir de e-mail", { ...ctx, action, records: createdRecordIds.length });
      return "enqueued";
    }

    if (valid.length === 0) {
      if (action !== "COMPLEMENTAR_CERTIFICATE") {
        return requestReview(
          invalid.length > 0
            ? `Nenhum anexo aceito: ${invalid.join(", ")}.`
            : "Esta regra exige um anexo, mas o e-mail não contém um arquivo compatível.",
          action,
          attachmentInfo,
        );
      }
      return reject(
        invalid.length > 0
          ? `Nenhum anexo válido (envie PDF, JPG ou PNG): ${invalid.join(", ")}.`
          : "E-mail sem anexo. Envie o certificado em PDF, JPG ou PNG.",
        student.id,
      );
    }

    // Retomada: os anexos já convertidos em certificado (mesma ordem, pois o
    // e-mail é o mesmo) não são criados de novo.
    const certificateIds = [...record.certificateIds];
    const createdRecordIds = [...(record.createdRecordIds ?? record.certificateIds)];
    const notes: string[] = [];
    if (invalid.length > 0) notes.push(`Anexos ignorados: ${invalid.join(", ")}.`);

    for (const attachment of valid.slice(createdRecordIds.length)) {
      const fileName = attachment.filename ?? `pedido-${createdRecordIds.length + 1}`;
      const result = deps.createEmailRecord
        ? await deps.createEmailRecord({
            action,
            student,
            subject: parsed.subject ?? "",
            body: bodyText,
            file: { fileName, mimeType: attachment.contentType, buffer: attachment.content },
          })
        : await deps.createCertificate({
            userId: student.id,
            folderName: student.name ?? student.email.split("@")[0],
            title: stripExtension(fileName) || parsed.subject || "Certificado",
            fileName,
            mimeType: attachment.contentType,
            buffer: attachment.content,
          });
      if (!result.ok) {
        if (createdRecordIds.length === 0) {
          if (deps.createEmailRecord && action !== "COMPLEMENTAR_CERTIFICATE") {
            return requestReview(result.reason, action, attachmentInfo);
          }
          return reject(result.reason, student.id);
        }
        if (deps.createEmailRecord && action !== "COMPLEMENTAR_CERTIFICATE") {
          return requestReview(result.reason, action, attachmentInfo);
        }
        notes.push(`${fileName}: ${result.reason}`);
        break;
      }
      createdRecordIds.push(result.id);
      if (action === "COMPLEMENTAR_CERTIFICATE" || action === "EXTENSION_CERTIFICATE") {
        certificateIds.push(result.id);
      }
      // Salva a cada certificado para não duplicar se cair no meio.
      await store.update(recordId, { certificateIds, createdRecordIds, userId: student.id, ruleAction: action, attachmentInfo });
    }

    if (!deps.createEmailRecord) {
      for (const certificateId of certificateIds) {
        if (!(await deps.enqueueCertificate(certificateId))) {
          throw new Error("A fila da análise automática não aceitou o job.");
        }
      }
    }

    await store.update(recordId, {
      status: "ENQUEUED",
      ruleAction: action,
      reason: notes.length > 0 ? truncate(notes.join(" "), MAX_REASON_CHARS) : null,
      processedAt: new Date(),
    });
    // Só marca como lido depois que a IA recebeu os jobs.
    await deps.markSeen(message.uid);
    log.info("E-mail importado", { ...ctx, certificados: certificateIds.length, pedidos: createdRecordIds.length });
    return "enqueued";
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    log.error("Falha ao processar e-mail", { ...ctx, error });
    if (!record) {
      // Falhou antes de registrar (ex.: e-mail malformado): registra para
      // contar as tentativas e não repetir para sempre.
      record = await store
        .create({
          mailboxId: mailbox.id,
          modality: mailbox.modality,
          messageId,
          uid: message.uid,
          uidValidity: message.uidValidity,
          attempts: 1,
          record: { fromAddress: "", subject: null, textBody: null, receivedAt: null },
        })
        .catch(() => null);
    }
    if (record) {
      await store
        .update(record.id, {
          status: "FAILED",
          reason: truncate(reason, MAX_REASON_CHARS),
        })
        .catch(() => undefined);
      if (record.attempts >= MAX_INBOUND_ATTEMPTS) {
        await deps.markSeen(message.uid).catch(() => undefined);
        return "gave-up";
      }
    }
    return "failed";
  }
}
