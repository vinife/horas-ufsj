import { z } from "zod";

export const authProviderSchema = z.enum(["google", "institucional"]);
export type AuthProvider = z.infer<typeof authProviderSchema>;

/** Perfil do login de demonstração (DEMO_LOGIN=true). */
export const demoLoginKindSchema = z.enum(["student", "admin"]);
export type DemoLoginKind = z.infer<typeof demoLoginKindSchema>;
