-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingSeen" TEXT[] DEFAULT ARRAY[]::TEXT[];
