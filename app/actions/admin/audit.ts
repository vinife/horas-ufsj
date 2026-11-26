"use server";

import type { ActionResult } from "@/lib/action-result";
import { auditStandalone } from "@/lib/audit/audit";
import { prismaChainReader, verifyChain, type VerifyResult } from "@/lib/audit/verify";
import { db } from "@/lib/db";
import { auditListSchema, entityHistorySchema } from "@/lib/schemas/audit.schema";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  getAuditFacets,
  listAuditEvents,
  listEntityHistory,
  type AuditEntry,
  type AuditFacets,
  type AuditPage,
} from "@/lib/server/data/audit";
import { parseOrThrow } from "@/lib/validators/parse";

/** Trilha de auditoria: somente leitura, só com a permissão canViewAuditLog. */
const PERMISSION = "canViewAuditLog" as const;

export async function listAuditEventsAction(input: unknown): Promise<ActionResult<AuditPage>> {
  return runAction("listAuditEventsAction", async () => {
    await requireAdmin(PERMISSION);
    return listAuditEvents(parseOrThrow(auditListSchema, input));
  });
}

export async function getAuditFacetsAction(): Promise<ActionResult<AuditFacets>> {
  return runAction("getAuditFacetsAction", async () => {
    await requireAdmin(PERMISSION);
    return getAuditFacets();
  });
}

export async function listEntityHistoryAction(input: unknown): Promise<ActionResult<AuditEntry[]>> {
  return runAction("listEntityHistoryAction", async () => {
    await requireAdmin(PERMISSION);
    return listEntityHistory(parseOrThrow(entityHistorySchema, input));
  });
}

/** "Verificar integridade": confere a cadeia inteira e registra a verificação. */
export async function verifyAuditChainAction(): Promise<ActionResult<VerifyResult>> {
  return runAction("verifyAuditChainAction", async () => {
    await requireAdmin(PERMISSION);
    const result = await verifyChain(prismaChainReader(db));
    await auditStandalone({
      action: "audit.verify",
      outcome: result.ok ? "success" : "error",
      metadata: { checked: result.checked, headSeq: result.headSeq, problem: result.problem },
    });
    return result;
  });
}
