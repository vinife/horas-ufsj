import { z } from "zod";
import { fileSchema } from "./upload.schema";
import {
  pageNumberSchema,
  pageSizeSchema,
  safeSearchQuerySchema,
  trimmedString,
} from "./common.schema";

// O aluno envia apenas o termo; os dados do estágio são preenchidos pela
// coordenação ao assinar e aprovar.
export const internshipSubmissionFormDataSchema = z.object({
  file: fileSchema,
});

const approveInternshipSubmissionSchema = z
  .object({
    decision: z.literal("allow"),
    file: fileSchema,
    company: trimmedString.min(1).max(160),
    supervisor: trimmedString.min(1).max(160),
    start: z.coerce.date(),
    end: z.coerce.date(),
  })
  .refine((value) => value.end > value.start, {
    message: "A data de término deve ser posterior à data de início.",
    path: ["end"],
  });

const denyInternshipSubmissionSchema = z.object({
  decision: z.literal("deny"),
  commentary: trimmedString
    .min(1, { message: "Comentário é obrigatório ao negar a submissão." })
    .max(1000),
});

export const reviewInternshipSubmissionSchema = z.discriminatedUnion(
  "decision",
  [approveInternshipSubmissionSchema, denyInternshipSubmissionSchema],
);

export const finalizeInternshipSchema = z.object({
  status: z.enum(["COMPLETED", "TERMINATED"]),
});

export const internshipSearchQuerySchema = z.object({
  q: safeSearchQuerySchema,
  page: pageNumberSchema,
  pageSize: pageSizeSchema,
});

export type InternshipSubmissionFormInput = z.infer<
  typeof internshipSubmissionFormDataSchema
>;
export type ReviewInternshipSubmissionInput = z.infer<
  typeof reviewInternshipSubmissionSchema
>;
export type FinalizeInternshipInput = z.infer<typeof finalizeInternshipSchema>;
export type InternshipSearchQueryInput = z.infer<
  typeof internshipSearchQuerySchema
>;
