import "server-only";

import { getSetting } from "@/lib/settings/server";
import { resolveMailConfig, type MailConfig } from "./config";

/** Configuração de e-mail em vigor (banco → .env → padrão). Nunca lança. */
export async function loadMailConfig(options: { fresh?: boolean } = {}): Promise<MailConfig> {
  const [smtp, inboxes] = await Promise.all([
    getSetting("mail.smtp", options),
    getSetting("mail.inboxes", options),
  ]);
  return resolveMailConfig(smtp, inboxes);
}
