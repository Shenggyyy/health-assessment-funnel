import { z } from "zod";
import { subscriptionSchema } from "./result";

export const payResponseSchema = z
  .object({
    paymentId: z.uuid(),
    status: z.literal("succeeded"),
    // 重放成功的流水时，当前订阅可能已经取消或过期。
    subscription: subscriptionSchema.extend({ currentPeriodEnd: z.iso.datetime() }).strict(),
  })
  .strict();

export type PayResponse = z.infer<typeof payResponseSchema>;
