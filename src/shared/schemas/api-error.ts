import { z } from "zod";

const detailSchema = z.object({ path: z.string(), issue: z.string() }).strict();

export const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: z.enum([
          "INVALID_JSON",
          "INVALID_SESSION_ID",
          "SESSION_NOT_FOUND",
          "SESSION_COMPLETED",
          "ASSESSMENT_NOT_READY",
          "IDEMPOTENCY_KEY_REUSED",
          "PAYLOAD_TOO_LARGE",
          "UNSUPPORTED_MEDIA_TYPE",
          "VALIDATION_ERROR",
          "INCOMPLETE_ANSWERS",
          "INTERNAL_ERROR",
        ]),
        message: z.string().min(1),
        details: z.array(detailSchema).optional(),
      })
      .strict(),
  })
  .strict();

export type ApiErrorBody = z.infer<typeof apiErrorSchema>["error"];
