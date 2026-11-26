import { describe, expect, test } from "bun:test";
import {
  isOnboardingKeyForRole,
  ONBOARDING_KEYS,
  onboardingKeySchema,
} from "./onboarding.schema";

describe("onboarding keys", () => {
  test("accepts only known keys", () => {
    expect(onboardingKeySchema.safeParse("student.estagio").success).toBe(true);
    expect(onboardingKeySchema.safeParse("student.perfil").success).toBe(false);
    expect(onboardingKeySchema.safeParse("").success).toBe(false);
  });

  test("student keys belong only to students", () => {
    expect(isOnboardingKeyForRole("student.complementar", "student")).toBe(true);
    expect(isOnboardingKeyForRole("student.complementar", "admin")).toBe(false);
  });

  test("admin keys belong only to admins", () => {
    expect(isOnboardingKeyForRole("admin.usuarios", "admin")).toBe(true);
    expect(isOnboardingKeyForRole("admin.usuarios", "student")).toBe(false);
  });

  test("every key has a role prefix", () => {
    for (const key of ONBOARDING_KEYS) {
      expect(
        isOnboardingKeyForRole(key, "student") ||
          isOnboardingKeyForRole(key, "admin"),
      ).toBe(true);
    }
  });
});
