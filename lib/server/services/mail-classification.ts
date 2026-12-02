import "server-only";

import { audit } from "@/lib/audit/audit";
import { diffChanges } from "@/lib/audit/diff";
import { db } from "@/lib/db";
import {
  emailRuleSetSchema,
  isActionAllowedForRuleSet,
  type EmailClassificationRule,
  type EmailRuleSetKey,
} from "@/lib/email/inbox/rules";
import { requireAdmin } from "@/lib/server/auth";
import { unprocessable } from "@/lib/server/errors";

const permissionByKey = {
  COMPLEMENTAR: "canManageComplementar",
  EXTENSAO: "canManageExtensao",
  ESTAGIO: "canManageEstagio",
  AI_EVALUATION: "canManageComplementar",
} as const;

export async function getMailClassificationRules(key: EmailRuleSetKey) {
  await requireAdmin(permissionByKey[key]);
  const row = await db.mailClassificationRuleSet.findUnique({ where: { key } });
  const rules = emailRuleSetSchema.parse(row?.rules ?? []);
  return { rules, version: row?.version ?? 0 };
}

export async function saveMailClassificationRules(
  key: EmailRuleSetKey,
  input: unknown,
) {
  const { admin } = await requireAdmin(permissionByKey[key]);
  const parsed = emailRuleSetSchema.safeParse(input);
  if (!parsed.success) throw unprocessable("Confira as regras informadas.", parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })));
  const rules: EmailClassificationRule[] = parsed.data;
  if (rules.some((rule) => !isActionAllowedForRuleSet(key, rule.action))) {
    throw unprocessable("Uma regra usa uma ação que não está disponível nesta área.");
  }

  return db.$transaction(async (tx) => {
    const before = await tx.mailClassificationRuleSet.findUnique({ where: { key } });
    const version = (before?.version ?? 0) + 1;
    const after = await tx.mailClassificationRuleSet.upsert({
      where: { key },
      create: { key, rules: rules as never, version, updatedById: admin.id },
      update: { rules: rules as never, version, updatedById: admin.id },
    });
    await audit(tx, {
      action: "mail.classification.update",
      entityType: "MailClassificationRuleSet",
      entityId: key,
      changes: diffChanges(before, after, { fields: ["version"] }),
      metadata: { key, ruleCount: rules.length, version },
    });
    return { rules, version: after.version };
  });
}
