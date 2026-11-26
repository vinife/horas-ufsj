"use server";

import type { ActionResult } from "@/lib/action-result";
import { db } from "@/lib/db";
import { runAction } from "@/lib/server/action";
import { requireStudent } from "@/lib/server/auth";
import { getStudentNotificationCounts } from "@/lib/server/data/notifications";
import {
  studentNotificationTabSchema,
  type StudentNotificationCounts,
  type StudentNotificationTab,
} from "@/lib/schemas/student-notification.schema";
import { parseOrThrow } from "@/lib/validators/parse";

const SEEN_FIELD: Record<
  StudentNotificationTab,
  "studentSeenComplementarAt" | "studentSeenExtensaoAt" | "studentSeenEstagioAt"
> = {
  complementar: "studentSeenComplementarAt",
  extensao: "studentSeenExtensaoAt",
  estagio: "studentSeenEstagioAt",
};

export async function getStudentNotificationCountsAction(): Promise<
  ActionResult<StudentNotificationCounts>
> {
  return runAction("getStudentNotificationCountsAction", async () => {
    const session = await requireStudent();
    return getStudentNotificationCounts(session.sub);
  });
}

export async function markStudentNotificationsSeenAction(
  tab: StudentNotificationTab,
): Promise<ActionResult<null>> {
  return runAction("markStudentNotificationsSeenAction", async () => {
    const session = await requireStudent();
    const validTab = parseOrThrow(studentNotificationTabSchema, tab);
    await db.user.update({
      where: { id: session.sub },
      data: { [SEEN_FIELD[validTab]]: new Date() },
    });
    return null;
  });
}
