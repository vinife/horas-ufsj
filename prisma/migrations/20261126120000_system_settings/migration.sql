-- Configurações do sistema editáveis pelo admin (lib/settings/).

-- CreateTable
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SettingAuditLog" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "adminName" TEXT,
    "changedFields" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SettingAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SettingAuditLog_createdAt_idx" ON "SettingAuditLog"("createdAt" DESC);

-- AddForeignKey
ALTER TABLE "SystemSetting" ADD CONSTRAINT "SystemSetting_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Os limites totais saem de SystemConfig e vão para a configuração "hours".
-- O valor é parcial: os demais campos vêm dos padrões em lib/settings/definitions/hours.ts.
INSERT INTO "SystemSetting" ("key", "value", "version", "updatedAt")
SELECT 'hours',
       jsonb_build_object('complementarLimit', "complementarLimit", 'extensaoLimit', "extensaoLimit"),
       1,
       CURRENT_TIMESTAMP
FROM "SystemConfig"
WHERE "id" = 'current_config'
ON CONFLICT ("key") DO NOTHING;

-- AlterTable
ALTER TABLE "SystemConfig" DROP COLUMN "complementarLimit",
DROP COLUMN "extensaoLimit";
