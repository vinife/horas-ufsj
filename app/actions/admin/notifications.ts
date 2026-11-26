"use server";

import type { ActionResult } from "@/lib/action-result";
import { runAction } from "@/lib/server/action";
import { requireAdmin } from "@/lib/server/auth";
import {
  getAdminNotificationCounts,
  type AdminNotificationCounts,
} from "@/lib/server/data/notifications";

export async function getAdminNotificationCountsAction(): Promise<
  ActionResult<AdminNotificationCounts>
> {
  return runAction("getAdminNotificationCountsAction", async () => {
    const { admin } = await requireAdmin();
    return getAdminNotificationCounts(admin.permissions);
  });
}
