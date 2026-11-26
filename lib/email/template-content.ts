import "server-only";

import { getSetting } from "@/lib/settings/server";
import type { TemplateContent, TemplateId } from "./template-definitions";

/** Texto do template em vigor (Configurações → E-mail → Templates). */
export async function getTemplateContent(id: TemplateId): Promise<TemplateContent> {
  return (await getSetting("mail.templates"))[id];
}
