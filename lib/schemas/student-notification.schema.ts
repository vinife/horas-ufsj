import { z } from "zod";

export const studentNotificationTabSchema = z.enum([
  "complementar",
  "extensao",
  "estagio",
]);

export const markStudentNotificationsSeenSchema = z.object({
  tab: studentNotificationTabSchema,
});

export type StudentNotificationTab = z.infer<
  typeof studentNotificationTabSchema
>;
export type StudentNotificationCounts = Record<StudentNotificationTab, number>;
