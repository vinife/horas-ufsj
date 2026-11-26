import { z } from "zod";
import {
  defaultTemplateContents,
  TEMPLATE_IDS,
  type TemplateContent,
  type TemplateId,
} from "@/lib/email/template-definitions";
import type { SettingDefinition } from "../types";

const templateContentSchema = z.object({
  subject: z.string().trim().min(1, "Informe o assunto.").max(300, "Assunto muito longo."),
  title: z.string().trim().min(1, "Informe o título.").max(200, "Título muito longo."),
  body: z.string().trim().min(1, "Informe o corpo do e-mail.").max(10_000, "Texto muito longo."),
});

export const templatesSettingSchema = z.object(
  Object.fromEntries(TEMPLATE_IDS.map((id) => [id, templateContentSchema])) as Record<
    TemplateId,
    typeof templateContentSchema
  >,
);

export type TemplatesSetting = Record<TemplateId, TemplateContent>;

export const templatesSetting: SettingDefinition<TemplatesSetting> = {
  key: "mail.templates",
  label: "Templates de e-mail",
  schema: templatesSettingSchema as z.ZodType<TemplatesSetting>,
  secretFields: [],
  defaults: defaultTemplateContents,
};
