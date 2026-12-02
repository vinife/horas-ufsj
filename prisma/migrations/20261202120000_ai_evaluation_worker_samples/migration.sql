ALTER TABLE "AiEvaluationReview"
    ADD COLUMN "studentName" TEXT,
    ADD COLUMN "fileName" TEXT,
    ADD COLUMN "mimeType" TEXT,
    ADD COLUMN "fileBytes" BYTEA,
    ADD COLUMN "aiStatus" "AiStatus" NOT NULL DEFAULT 'QUEUED',
    ADD COLUMN "aiSuggestedTitle" TEXT,
    ADD COLUMN "aiSuggestedHours" INTEGER,
    ADD COLUMN "aiSuggestedHourType" "ComplementarHourType",
    ADD COLUMN "aiFeedback" TEXT,
    ADD COLUMN "aiRaw" JSONB;

CREATE INDEX "AiEvaluationReview_aiStatus_createdAt_idx"
    ON "AiEvaluationReview"("aiStatus", "createdAt");
