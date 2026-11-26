import { z } from "zod";

/** Uma chave por aba: `<papel>.<aba>`. Guardadas em `User.onboardingSeen`. */
export const ONBOARDING_KEYS = [
  "student.complementar",
  "student.extensao",
  "student.estagio",
  "admin.complementar",
  "admin.extensao",
  "admin.estagio",
  "admin.usuarios",
] as const;

export const onboardingKeySchema = z.enum(ONBOARDING_KEYS);

export type OnboardingKey = z.infer<typeof onboardingKeySchema>;

/** A chave pertence ao papel de quem está marcando? */
export function isOnboardingKeyForRole(
  key: OnboardingKey,
  role: "student" | "admin",
): boolean {
  return key.startsWith(`${role}.`);
}
