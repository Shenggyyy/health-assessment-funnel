import { AppError } from "@/server/http/errors";
import {
  extendSubscription,
  findPayment,
  findPaymentSession,
  insertPayment,
  linkPayment,
  withPaymentTransaction,
} from "@/server/repositories/payment.repository";
import { payResponseSchema, type PayResponse } from "@/shared/schemas/payment";
import type { PayRequest } from "@/shared/schemas/requests";
import type { Subscription } from "@/shared/schemas/result";

function paymentView(paymentId: string, subscription: Subscription): PayResponse {
  return payResponseSchema.parse({
    paymentId,
    status: "succeeded",
    subscription: {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
    },
  });
}

export function pay(request: PayRequest, now: Date) {
  return withPaymentTransaction(async (tx) => {
    const session = await findPaymentSession(tx, request.sessionId);
    if (!session) throw new AppError("SESSION_NOT_FOUND");

    const paymentId = await insertPayment(tx, session.userId, request, now);
    if (!paymentId) {
      // 冲突方提交后再读原流水。两个 UUID 都取自数据库，避免大小写造成误判。
      const original = await findPayment(tx, request.idempotencyKey);
      if (original.sessionId !== session.id) throw new AppError("IDEMPOTENCY_KEY_REUSED");
      if (original.status !== "succeeded" || !original.subscription) {
        throw new Error("Inconsistent payment record");
      }
      return paymentView(original.id, original.subscription);
    }

    const subscription = await extendSubscription(tx, session.userId, request.plan, now);
    await linkPayment(tx, paymentId, subscription.id);
    return paymentView(paymentId, subscription);
  });
}
