"use server";

import { runAction } from "@/lib/server/action";
import { parseOrThrow } from "@/lib/validators/parse";
import { aiEvaluationReviewSchema } from "@/lib/schemas/ai-evaluation.schema";
import { disconnectAiEvaluationGmail, importAiEvaluationEmails, saveAiEvaluationReview } from "@/lib/server/services/ai-email-evaluation";
import { requireAdmin } from "@/lib/server/auth";

export async function saveAiEvaluationReviewAction(input: unknown) {
  return runAction("saveAiEvaluationReviewAction", async () => {
    await requireAdmin("canManageComplementar");
    const parsed = parseOrThrow(aiEvaluationReviewSchema, input);
    await saveAiEvaluationReview(parsed);
    return { ok: true };
  });
}

export async function disconnectAiEvaluationGmailAction() {
  return runAction("disconnectAiEvaluationGmailAction", async () => {
    await requireAdmin("canManageComplementar");
    await disconnectAiEvaluationGmail();
    return { ok: true };
  });
}

export async function importAiEvaluationEmailsAction() {
  return runAction("importAiEvaluationEmailsAction", async () => {
    await requireAdmin("canManageComplementar");
    return importAiEvaluationEmails();
  });
}
