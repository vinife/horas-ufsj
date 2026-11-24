-- AlterTable
ALTER TABLE "User" ADD COLUMN     "complementarCompletedNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "estagioCapNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "extensaoCompletedNotifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SystemConfig" ALTER COLUMN "extensaoLimit" SET DEFAULT 330,
ALTER COLUMN "complementarLimit" SET DEFAULT 270;

-- Atualiza a configuração vigente para os totais exigidos.
UPDATE "SystemConfig" SET "extensaoLimit" = 330, "complementarLimit" = 270 WHERE "id" = 'current_config';
