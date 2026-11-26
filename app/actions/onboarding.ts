"use server";

import type { ActionResult } from "@/lib/action-result";
import { db } from "@/lib/db";
import { runAction } from "@/lib/server/action";
import { requireSession } from "@/lib/server/auth";
import { forbidden } from "@/lib/server/errors";
import {
  isOnboardingKeyForRole,
  onboardingKeySchema,
} from "@/lib/schemas/onboarding.schema";
import { parseOrThrow } from "@/lib/validators/parse";

/** Marca o "Como funciona" de uma aba como visto (idempotente). */
export async function markOnboardingSeenAction(
  key: string,
): Promise<ActionResult<null>> {
  return runAction("markOnboardingSeenAction", async () => {
    const session = await requireSession();
    const validKey = parseOrThrow(onboardingKeySchema, key);
    if (!isOnboardingKeyForRole(validKey, session.role)) throw forbidden();

    const user = await db.user.findUnique({
      where: { id: session.sub },
      select: { onboardingSeen: true },
    });
    if (!user || user.onboardingSeen.includes(validKey)) return null;

    await db.user.update({
      where: { id: session.sub },
      data: { onboardingSeen: { push: validKey } },
    });
    return null;
  });
}
