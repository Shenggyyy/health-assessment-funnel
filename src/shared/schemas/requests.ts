import { z } from "zod";
import { answersSchema, questionKeySchema } from "./answers";

const questionCount = questionKeySchema.options.length;

export const patchAnswersSchema = z
  .object({
    clientSeq: z.int().min(1).max(2_147_483_647),
    currentStep: z.int().min(0).max(questionCount).optional(),
    answers: answersSchema
      .partial()
      .strict()
      .refine((answers) => {
        const values = Object.values(answers);
        return (
          values.length >= 1 &&
          values.length <= questionCount &&
          values.every((value) => value !== undefined)
        );
      }, "Expected one or more answers"),
  })
  .strict();

export const paySchema = z
  .object({
    sessionId: z.uuid(),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    plan: z.literal("monthly").default("monthly"),
  })
  .strict();

export type PatchAnswers = z.infer<typeof patchAnswersSchema>;
export type PayRequest = z.infer<typeof paySchema>;
