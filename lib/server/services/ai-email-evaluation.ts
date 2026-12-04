import "server-only";

import { google } from "googleapis";
import { db } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { decryptSecret, encryptSecret } from "@/lib/settings/crypto";
import { audit, auditStandalone } from "@/lib/audit/audit";
import { requireAdmin } from "@/lib/server/auth";
import { forbidden, notFound } from "@/lib/server/errors";
import { enqueueAiEvaluation } from "@/lib/queue";
import { classifyEmail, emailRuleSetSchema, type EmailRuleMessage } from "@/lib/email/inbox/rules";

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const REDIRECT_URI = `${process.env.AUTH_URL}/api/admin/ai-evaluation/callback`;

export function isAiEmailEvaluationEnabled() {
  return process.env.APP_ENV === "development" && process.env.AI_EMAIL_EVALUATION_ENABLED === "true";
}

export async function requireAiEvaluationAdmin() {
  const context = await requireAdmin("canManageComplementar");
  if (context.session.provider === "demo") {
    throw forbidden("A avaliação não está disponível para contas de demonstração.");
  }
  return context;
}

function oauthClient() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.AUTH_URL) {
    throw new Error("Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e AUTH_URL para usar a avaliação por e-mail.");
  }
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, REDIRECT_URI);
}

export async function createGmailAuthorizationUrl() {
  if (!isAiEmailEvaluationEnabled()) throw forbidden("Ferramenta desativada.");
  const { admin } = await requireAiEvaluationAdmin();
  const oauth = oauthClient();
  const state = crypto.randomUUID();
  const redis = await getRedis();
  await redis.set(`ai-eval:oauth-state:${state}`, admin.id, { EX: 600 });
  return oauth.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [SCOPE],
    state,
  });
}

export async function finishGmailAuthorization(request: Request) {
  if (!isAiEmailEvaluationEnabled()) throw forbidden("Ferramenta desativada.");
  const { admin } = await requireAiEvaluationAdmin();
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!state || !code) throw forbidden("A autorização do Gmail foi cancelada ou expirou.");
  const redis = await getRedis();
  const owner = await redis.getDel(`ai-eval:oauth-state:${state}`);
  if (!owner || owner !== admin.id) throw forbidden("A autorização do Gmail expirou.");

  const oauth = oauthClient();
  const { tokens } = await oauth.getToken(code);
  if (!tokens.refresh_token) throw new Error("O Google não forneceu autorização renovável. Tente conectar novamente.");
  oauth.setCredentials(tokens);
  const gmail = google.gmail({ version: "v1", auth: oauth });
  const profile = await gmail.users.getProfile({ userId: "me" });
  const connectedEmail = profile.data.emailAddress?.toLowerCase();
  if (!connectedEmail) throw forbidden("O Google não informou qual caixa foi conectada.");
  // Token renovável criptografado em Redis, vinculado ao admin que autorizou.
  await redis.set(`ai-eval:gmail-token:${admin.id}`, encryptSecret(JSON.stringify({
    refresh_token: tokens.refresh_token,
    connectedEmail,
  })));
  await auditStandalone({ action: "ai.evaluation.gmail.connect", metadata: { connectedEmail } });
  return connectedEmail;
}

async function gmailForCurrentAdmin() {
  const { admin } = await requireAiEvaluationAdmin();
  const redis = await getRedis();
  const stored = await redis.get(`ai-eval:gmail-token:${admin.id}`);
  if (!stored) return null;
  const saved = JSON.parse(decryptSecret(stored)) as { refresh_token: string; connectedEmail: string };
  const oauth = oauthClient();
  oauth.setCredentials({ refresh_token: saved.refresh_token });
  return { gmail: google.gmail({ version: "v1", auth: oauth }), connectedEmail: saved.connectedEmail, admin };
}

type GmailPart = {
  mimeType?: string | null;
  filename?: string | null;
  partId?: string | null;
  body?: { data?: string | null; attachmentId?: string | null; size?: number | null };
  parts?: GmailPart[];
};
type GmailMessage = {
  id?: string | null;
  threadId?: string | null;
  internalDate?: string | null;
  payload?: GmailPart & { headers?: { name?: string | null; value?: string | null }[] | null };
};
const MAX_EVALUATION_FILE_BYTES = 18 * 1024 * 1024;
const MAX_EVALUATION_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_EVALUATION_FILES_PER_IMPORT = 50;
const EVALUATION_MIME_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"]);

function decodeBody(part: GmailPart): string {
  if (part.mimeType === "text/plain" && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  if (part.mimeType === "text/html" && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8").replace(/<[^>]*>/g, " ");
  return (part.parts ?? []).map(decodeBody).filter(Boolean).join("\n");
}
function collectParts(parts: GmailPart[] = [], prefix = ""): { part: GmailPart; key: string }[] {
  return parts.flatMap((part, index) => {
    const key = prefix ? `${prefix}.${index}` : String(index);
    return [{ part, key }, ...collectParts(part.parts ?? [], key)];
  });
}
function header(message: GmailMessage, name: string) {
  return message.payload?.headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
}
function gmailRuleMessage(message: GmailMessage): EmailRuleMessage {
  const parts = collectParts(message.payload ? [message.payload] : []);
  return {
    from: header(message, "From"),
    to: header(message, "To"),
    subject: header(message, "Subject"),
    body: decodeBody((message.payload ?? {}) as GmailPart),
    attachments: parts
      .filter(({ part }) => Boolean(part.filename || part.body?.attachmentId))
      .map(({ part }) => ({ fileName: part.filename ?? "sem nome", mimeType: part.mimeType ?? "application/octet-stream" })),
  };
}
function emailAddress(from: string) {
  return from.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}(?=$|[\s>,;])/i)?.[0]?.toLowerCase() ?? null;
}
function studentAddress(from: string) {
  const email = emailAddress(from);
  return email?.endsWith("@aluno.ufsj.edu.br") ? email : null;
}
function humanDecision(text: string): "APPROVED" | "REJECTED" | null {
  if (/\b(não|nao)\b.{0,50}\b(aprovad[oa]s?|deferid[oa]s?|recusad[oa]s?|indeferid[oa]s?)\b/i.test(text)) return null;
  if (/\b(aprovad[oa]s?|deferid[oa]s?)\b/i.test(text)) return "APPROVED";
  if (/\b(recusad[oa]s?|indeferid[oa]s?)\b/i.test(text)) return "REJECTED";
  return null;
}
function isGoogleNotFound(error: unknown) {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && error.code === 404) return true;
  if (!("response" in error) || !error.response || typeof error.response !== "object") return false;
  return "status" in error.response && error.response.status === 404;
}
function isGoogleQuotaExceeded(error: unknown) {
  if (!error || typeof error !== "object") return false;
  if ("code" in error && (error.code === 429 || error.code === 403)) {
    const message = "message" in error ? String(error.message) : "";
    return error.code === 429 || /quota exceeded|rate limit/i.test(message);
  }
  return "message" in error && /quota exceeded|rate limit/i.test(String(error.message));
}

export async function getAiEmailEvaluationData() {
  const { admin } = await requireAiEvaluationAdmin();
  const redis = await getRedis();
  const stored = await redis.get(`ai-eval:gmail-token:${admin.id}`);
  const connectedEmail = stored
    ? (JSON.parse(decryptSecret(stored)) as { connectedEmail: string }).connectedEmail
    : null;
  const rows = await db.aiEvaluationReview.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    select: {
      id: true, gmailMessageId: true, studentEmail: true, studentName: true,
      subject: true, fileName: true, mimeType: true, certificateId: true,
      humanResponse: true, aiStatus: true, aiDecision: true,
      studentMessageBody: true,
      aiSuggestedTitle: true, aiSuggestedHours: true, aiSuggestedHourType: true,
      aiFeedback: true, humanDecision: true, match: true, createdAt: true,
    },
  });
  return {
    connectedEmail,
    messages: rows.map((row) => ({
      ...row,
      subject: row.subject ?? "(sem assunto)",
      replyText: row.humanResponse ?? "",
      humanDecision: row.humanDecision === "APPROVED" || row.humanDecision === "REJECTED" ? row.humanDecision : null,
      receivedAt: row.createdAt.toISOString(),
    })),
    reviews: rows,
  };
}

export async function importAiEvaluationEmails() {
  if (!isAiEmailEvaluationEnabled()) throw forbidden("Ferramenta desativada.");
  const connected = await gmailForCurrentAdmin();
  if (!connected) throw forbidden("Conecte uma conta do Gmail antes de importar os pedidos.");
  const listed = await connected.gmail.users.messages.list({
    userId: "me",
    q: "from:(@aluno.ufsj.edu.br) has:attachment",
    maxResults: MAX_EVALUATION_FILES_PER_IMPORT,
  }).catch((error: unknown) => {
    if (isGoogleQuotaExceeded(error)) {
      throw new Error("O Gmail atingiu o limite de consultas. Aguarde um minuto e tente importar novamente.");
    }
    throw error;
  });
  const ruleSet = await db.mailClassificationRuleSet.findUnique({
    where: { key: "AI_EVALUATION" },
    select: { rules: true },
  });
  const rules = emailRuleSetSchema.parse(ruleSet?.rules ?? []);
  let imported = 0;
  let reviewed = 0;
  let totalBytes = 0;
  const threads = new Map<string, GmailMessage[]>();
  importLoop: for (const reference of listed.data.messages ?? []) {
    if (imported + reviewed >= MAX_EVALUATION_FILES_PER_IMPORT || totalBytes >= MAX_EVALUATION_TOTAL_BYTES) break;
    if (!reference.id) continue;
    let threadId = reference.threadId;
    if (!threadId) {
      try {
        const listedMessage = await connected.gmail.users.messages.get({
          userId: "me",
          id: reference.id,
          format: "minimal",
        });
        threadId = listedMessage.data.threadId;
      } catch (error) {
        if (isGoogleNotFound(error)) continue;
        if (isGoogleQuotaExceeded(error)) {
          if (imported) break importLoop;
          throw new Error("O Gmail atingiu o limite de consultas. Aguarde um minuto e tente importar novamente.");
        }
        throw error;
      }
    }
    if (!threadId) continue;
    let all = threads.get(threadId);
    if (!all) {
      try {
        const thread = await connected.gmail.users.threads.get({ userId: "me", id: threadId, format: "full" });
        all = (thread.data.messages ?? []) as GmailMessage[];
        threads.set(threadId, all);
      } catch (error) {
        if (isGoogleNotFound(error)) continue;
        if (isGoogleQuotaExceeded(error)) {
          if (imported) break importLoop;
          throw new Error("O Gmail atingiu o limite de consultas. Aguarde um minuto e tente importar novamente.");
        }
        throw error;
      }
    }
    const actionByMessageId = new Map<string, string | null>();
    for (const message of all) {
      if (!message.id) continue;
      actionByMessageId.set(message.id, classifyEmail(rules, gmailRuleMessage(message))?.action ?? null);
    }
    for (const incoming of all) {
      const from = header(incoming, "From");
      const sender = studentAddress(from);
      if (!sender || !incoming.id) continue;
      const allParts = collectParts(incoming.payload ? [incoming.payload] : []).filter(({ part }) =>
        Boolean(part.body?.attachmentId || part.body?.data || part.filename),
      );
      if (!allParts.length) continue;
      const parts = allParts.filter(({ part }) =>
        EVALUATION_MIME_TYPES.has(part.mimeType ?? "") && Boolean(part.body?.attachmentId || part.body?.data),
      );
      const requestAction = actionByMessageId.get(incoming.id);
      const replies = all.filter((message) =>
        message.id !== incoming.id &&
        actionByMessageId.get(message.id ?? "") === "AI_ADMIN_RESPONSE" &&
        emailAddress(header(message, "From")) === connected.connectedEmail,
      );
      const humanResponse = replies.map((message) => decodeBody((message.payload ?? {}) as GmailPart)).join("\n").trim().slice(0, 6000);
      const studentMessageBody = decodeBody((incoming.payload ?? {}) as GmailPart).trim().slice(0, 6000);
      const candidateParts = requestAction === "AI_REQUEST" && parts.length ? parts : allParts;
      for (const { part, key } of candidateParts) {
        if (imported + reviewed >= MAX_EVALUATION_FILES_PER_IMPORT || totalBytes >= MAX_EVALUATION_TOTAL_BYTES) break importLoop;
        const stableAttachmentKey = part.body?.attachmentId ?? part.partId ?? key;
        const evaluationKey = `${incoming.id}:${stableAttachmentKey}`;
        const existing = await db.aiEvaluationReview.findUnique({
          where: { gmailMessageId: evaluationKey },
          select: { id: true, aiStatus: true, humanResponse: true, reviewedAt: true, mimeType: true },
        });
        if (existing && humanResponse && existing.humanResponse !== humanResponse) {
          const parsedDecision = humanDecision(humanResponse);
          await db.$transaction(async (tx) => {
            const updated = await tx.aiEvaluationReview.update({
              where: { id: existing.id },
              data: {
                humanResponse,
                ...(existing.reviewedAt ? {} : { humanDecision: parsedDecision, match: "UNREVIEWED" }),
              },
            });
            await audit(tx, {
              action: "ai.evaluation.import",
              entityType: "AiEvaluationReview",
              entityId: updated.id,
              metadata: { gmailMessageId: evaluationKey, responseUpdated: true },
            });
          });
        }
        if (existing?.mimeType && (existing.aiStatus === "COMPLETED" || existing.aiStatus === "PROCESSING" || existing.aiStatus === "QUEUED")) {
          continue;
        }
        if (requestAction === "IGNORE") continue;
        if (requestAction !== "AI_REQUEST" || !EVALUATION_MIME_TYPES.has(part.mimeType ?? "") || !(part.body?.attachmentId || part.body?.data)) {
          const review = await db.$transaction(async (tx) => {
            const sample = await tx.aiEvaluationReview.upsert({
              where: { gmailMessageId: evaluationKey },
              create: {
                gmailMessageId: evaluationKey,
                studentEmail: sender,
                studentName: header(incoming, "From").replace(/<[^>]*>/g, "").replace(/"/g, "").trim() || null,
                subject: header(incoming, "Subject") || "Pedido de horas complementares",
                fileName: part.filename || `anexo-${key}`,
                mimeType: part.mimeType ?? "application/octet-stream",
                humanResponse: humanResponse || null,
                studentMessageBody,
                humanDecision: humanDecision(humanResponse),
                aiStatus: "NEEDS_REVIEW",
                aiFeedback: "Nenhuma regra identificou este e-mail como pedido. Ajuste as regras e importe novamente.",
              },
              update: {
                humanResponse: humanResponse || undefined,
                studentMessageBody,
                aiStatus: "NEEDS_REVIEW",
                aiFeedback: "Nenhuma regra identificou este e-mail como pedido. Ajuste as regras e importe novamente.",
              },
              select: { id: true },
            });
            if (!existing) {
              await audit(tx, {
                action: "ai.evaluation.import",
                entityType: "AiEvaluationReview",
                entityId: sample.id,
                metadata: { gmailMessageId: evaluationKey, studentEmail: sender, needsRuleReview: true },
              });
            }
            return sample;
          });
          void review;
          reviewed += 1;
          continue;
        }
        const size = part.body?.size ?? 0;
        if (size > MAX_EVALUATION_FILE_BYTES || size + totalBytes > MAX_EVALUATION_TOTAL_BYTES) continue;
        let attachment;
        try {
          attachment = part.body?.attachmentId
            ? await connected.gmail.users.messages.attachments.get({ userId: "me", messageId: incoming.id, id: part.body.attachmentId })
            : null;
        } catch (error) {
          if (isGoogleNotFound(error)) continue;
          if (isGoogleQuotaExceeded(error)) {
            if (imported) break importLoop;
            throw new Error("O Gmail atingiu o limite de consultas. Aguarde um minuto e tente importar novamente.");
          }
          throw error;
        }
        const encoded = attachment?.data.data ?? part.body?.data;
        if (!encoded) continue;
        const fileBytes = Buffer.from(encoded, "base64url");
        if (!fileBytes.length || fileBytes.length > MAX_EVALUATION_FILE_BYTES) continue;
        if (fileBytes.length + totalBytes > MAX_EVALUATION_TOTAL_BYTES) continue;
        const subject = header(incoming, "Subject") || "Pedido de horas complementares";
        const fromName = header(incoming, "From").replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
        const row = await db.$transaction(async (tx) => {
          const sample = await tx.aiEvaluationReview.upsert({
            where: { gmailMessageId: evaluationKey },
            create: {
              gmailMessageId: evaluationKey,
              studentEmail: sender,
              studentName: fromName || null,
              subject,
              fileName: part.filename || `anexo-${key}`,
              mimeType: part.mimeType ?? "application/octet-stream",
              fileBytes,
              humanResponse: humanResponse || null,
              studentMessageBody,
              humanDecision: humanDecision(humanResponse),
              aiStatus: "QUEUED",
            },
            update: {
              humanResponse: humanResponse || undefined,
              studentMessageBody,
              humanDecision: existing?.reviewedAt ? undefined : (humanDecision(humanResponse) ?? undefined),
              fileBytes,
              aiStatus: "QUEUED",
            },
            select: { id: true },
          });
          if (!existing || !existing.mimeType) {
            await audit(tx, {
              action: "ai.evaluation.import",
              entityType: "AiEvaluationReview",
              entityId: sample.id,
              metadata: { gmailMessageId: evaluationKey, studentEmail: sender, fileName: part.filename ?? null },
            });
          } else if (existing.aiStatus === "FAILED") {
            await audit(tx, {
              action: "ai.evaluation.queue.retry",
              entityType: "AiEvaluationReview",
              entityId: sample.id,
              metadata: { gmailMessageId: evaluationKey },
            });
          }
          return sample;
        });
        const queued = await enqueueAiEvaluation(row.id);
        if (!queued) {
          await db.$transaction(async (tx) => {
            await tx.aiEvaluationReview.update({ where: { id: row.id }, data: { aiStatus: "FAILED", aiFeedback: "Não foi possível iniciar a análise. Tente importar novamente." } });
            await audit(tx, {
              action: "ai.evaluation.queue.fail",
              entityType: "AiEvaluationReview",
              entityId: row.id,
              outcome: "error",
              metadata: { gmailMessageId: evaluationKey },
            });
          });
        } else {
          imported += 1;
          totalBytes += fileBytes.length;
        }
      }
    }
  }
  await auditStandalone({ action: "ai.evaluation.gmail.import", metadata: { imported, needsReview: reviewed } });
  return { imported, needsReview: reviewed };
}

export async function disconnectAiEvaluationGmail() {
  if (!isAiEmailEvaluationEnabled()) throw forbidden("Ferramenta desativada.");
  const { admin } = await requireAiEvaluationAdmin();
  const redis = await getRedis();
  const key = `ai-eval:gmail-token:${admin.id}`;
  const stored = await redis.get(key);
  if (stored) {
    const saved = JSON.parse(decryptSecret(stored)) as { refresh_token: string };
    await oauthClient().revokeToken(saved.refresh_token).catch(() => undefined);
  }
  await redis.del(key);
  await auditStandalone({ action: "ai.evaluation.gmail.disconnect" });
}

export async function saveAiEvaluationReview(input: { gmailMessageId: string; humanDecision: "APPROVED" | "REJECTED" }) {
  if (!isAiEmailEvaluationEnabled()) throw forbidden("Ferramenta desativada.");
  const { admin, session } = await requireAiEvaluationAdmin();
  await db.$transaction(async (tx) => {
    const before = await tx.aiEvaluationReview.findUnique({ where: { gmailMessageId: input.gmailMessageId } });
    if (!before || !before.aiDecision) {
      throw notFound("Análise de IA não encontrada para este e-mail.");
    }
    const match = before.aiDecision === input.humanDecision ? "MATCH" : "MISMATCH";
    const after = await tx.aiEvaluationReview.update({
      where: { gmailMessageId: input.gmailMessageId },
      data: { humanDecision: input.humanDecision, match, reviewedById: admin.id, reviewedByEmail: session.email, reviewedAt: new Date() },
    });
    await audit(tx, {
      action: "ai.evaluation.review",
      entityType: "AiEvaluationReview",
      entityId: after.id,
      outcome: "success",
      changes: before ? { humanDecision: { before: before.humanDecision, after: input.humanDecision }, match: { before: before.match, after: match } } : undefined,
      metadata: { gmailMessageId: input.gmailMessageId, studentEmail: before.studentEmail, match },
    });
  });
}
