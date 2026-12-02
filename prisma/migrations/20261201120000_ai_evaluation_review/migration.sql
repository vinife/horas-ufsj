CREATE TYPE "AiEvaluationMatch" AS ENUM ('MATCH', 'MISMATCH', 'UNREVIEWED');

CREATE TABLE "AiEvaluationReview" (
    "id" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "studentEmail" TEXT NOT NULL,
    "subject" TEXT,
    "certificateId" TEXT,
    "humanResponse" TEXT,
    "aiDecision" "Status",
    "humanDecision" "Status",
    "match" "AiEvaluationMatch" NOT NULL DEFAULT 'UNREVIEWED',
    "reviewedById" TEXT,
    "reviewedByEmail" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiEvaluationReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiEvaluationReview_gmailMessageId_key" ON "AiEvaluationReview"("gmailMessageId");
CREATE INDEX "AiEvaluationReview_match_updatedAt_idx" ON "AiEvaluationReview"("match", "updatedAt");
