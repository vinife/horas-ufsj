ALTER TYPE "InboundEmailStatus" ADD VALUE 'NEEDS_REVIEW';
ALTER TYPE "AiStatus" ADD VALUE 'NEEDS_REVIEW';

ALTER TABLE "InboundEmail"
    ADD COLUMN "ruleAction" TEXT,
    ADD COLUMN "attachmentInfo" JSONB,
    ADD COLUMN "reviewBodyOverride" TEXT,
    ADD COLUMN "createdRecordIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "AiEvaluationReview"
    ADD COLUMN "studentMessageBody" TEXT;

CREATE TABLE "MailClassificationRuleSet" (
    "key" TEXT NOT NULL,
    "rules" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MailClassificationRuleSet_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "MailClassificationRuleSet_updatedById_fkey"
        FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
