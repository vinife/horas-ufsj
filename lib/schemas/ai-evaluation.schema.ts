import { z } from "zod";

export const aiEvaluationReviewSchema = z.object({
  gmailMessageId: z.string().min(1).max(200),
  humanDecision: z.enum(["APPROVED", "REJECTED"]),
});
