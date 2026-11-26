-- CreateEnum
CREATE TYPE "CertificateSource" AS ENUM ('UPLOAD', 'EMAIL');

-- CreateEnum
CREATE TYPE "MailModality" AS ENUM ('COMPLEMENTAR', 'EXTENSAO', 'ESTAGIO');

-- CreateEnum
CREATE TYPE "InboundEmailStatus" AS ENUM ('PROCESSING', 'ENQUEUED', 'REJECTED', 'FAILED');

-- AlterTable
ALTER TABLE "Certificate" ADD COLUMN     "source" "CertificateSource" NOT NULL DEFAULT 'UPLOAD';

-- CreateTable
CREATE TABLE "InboundEmail" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT NOT NULL,
    "modality" "MailModality" NOT NULL,
    "messageId" TEXT NOT NULL,
    "uid" INTEGER NOT NULL,
    "uidValidity" BIGINT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "subject" TEXT,
    "textBody" TEXT,
    "status" "InboundEmailStatus" NOT NULL DEFAULT 'PROCESSING',
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "certificateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "userId" TEXT,
    "receivedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InboundEmail_status_idx" ON "InboundEmail"("status");

-- CreateIndex
CREATE UNIQUE INDEX "InboundEmail_mailboxId_messageId_key" ON "InboundEmail"("mailboxId", "messageId");
