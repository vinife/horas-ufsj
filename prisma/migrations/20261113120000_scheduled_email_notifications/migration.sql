-- CreateEnum
CREATE TYPE "InternshipReminderKind" AS ENUM ('EXTENSION_WINDOW', 'PARTIAL_REPORT');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "adminDigestSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "InternshipReminder" (
    "id" TEXT NOT NULL,
    "internshipId" TEXT NOT NULL,
    "kind" "InternshipReminderKind" NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InternshipReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InternshipReminder_internshipId_kind_dueDate_key" ON "InternshipReminder"("internshipId", "kind", "dueDate");

-- AddForeignKey
ALTER TABLE "InternshipReminder" ADD CONSTRAINT "InternshipReminder_internshipId_fkey" FOREIGN KEY ("internshipId") REFERENCES "Internship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

