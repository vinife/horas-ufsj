-- CreateEnum
CREATE TYPE "InternshipFileStage" AS ENUM ('STUDENT_SUBMITTED', 'ADMIN_SIGNED');

-- AlterTable
ALTER TABLE "Internship" ALTER COLUMN "company" DROP NOT NULL,
ALTER COLUMN "supervisor" DROP NOT NULL,
ALTER COLUMN "start" DROP NOT NULL,
ALTER COLUMN "end" DROP NOT NULL;

-- AlterTable
ALTER TABLE "InternshipSubmission" ALTER COLUMN "company" DROP NOT NULL,
ALTER COLUMN "supervisor" DROP NOT NULL,
ALTER COLUMN "start" DROP NOT NULL,
ALTER COLUMN "end" DROP NOT NULL;

-- CreateTable
CREATE TABLE "InternshipSubmissionFile" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "stage" "InternshipFileStage" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InternshipSubmissionFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InternshipSubmissionFile_submissionId_version_key" ON "InternshipSubmissionFile"("submissionId", "version");

-- AddForeignKey
ALTER TABLE "InternshipSubmissionFile" ADD CONSTRAINT "InternshipSubmissionFile_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "InternshipSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: registra o arquivo atual de cada submissão existente como v1
INSERT INTO "InternshipSubmissionFile" ("id", "submissionId", "version", "stage", "fileName", "fileUrl", "fileId", "createdAt")
SELECT
    'isf_' || md5(s."id" || random()::text),
    s."id",
    1,
    'STUDENT_SUBMITTED',
    CASE WHEN s."kind" = 'EXTENSION' THEN 'Termo-Aditivo' ELSE 'Termo-de-Compromisso' END || '_v1-enviado-aluno',
    s."fileUrl",
    s."fileId",
    s."createdAt"
FROM "InternshipSubmission" s;
