import { z } from "zod";
import { answersSchema, questionKeySchema, type QuestionKey } from "./answers";

export const createSessionSchema = z.object({}).strict();
export const sessionIdSchema = z.uuid();
export const sessionParamsSchema = z.object({ sessionId: sessionIdSchema }).strict();

export const createdSessionSchema = z
  .object({
    sessionId: sessionIdSchema,
    status: z.literal("in_progress"),
    currentStep: z.literal(0),
    maxClientSeq: z.literal(0),
    answers: z.object({}).strict(),
  })
  .strict();

export const sessionProgressSchema = z
  .object({
    sessionId: sessionIdSchema,
    status: z.enum(["in_progress", "completed"]),
    currentStep: z.int().min(0).max(questionKeySchema.options.length),
    maxClientSeq: z.int().min(0).max(2_147_483_647),
    completedAt: z.iso.datetime().nullable(),
  })
  .strict();

export const sessionSchema = sessionProgressSchema
  .extend({ answers: answersSchema.partial().strict() })
  .strict();

export const patchResponseSchema = z
  .object({
    applied: z.array(questionKeySchema),
    ignored: z.array(questionKeySchema),
    session: sessionSchema,
  })
  .strict();

export type SessionParams = z.infer<typeof sessionParamsSchema>;
export type AnswerValue = z.infer<typeof answersSchema>[QuestionKey];
export type Session = z.infer<typeof sessionSchema>;
export type PatchResponse = z.infer<typeof patchResponseSchema>;
