import type { Prisma, Subscription } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import type { PayRequest } from "@/shared/schemas/requests";

type Tx = Prisma.TransactionClient;

export function withPaymentTransaction<T>(work: (tx: Tx) => Promise<T>) {
  return getDb().$transaction(work);
}

export function findPaymentSession(tx: Tx, sessionId: string) {
  return tx.quizSession.findUnique({
    where: { id: sessionId },
    select: { id: true, userId: true },
  });
}

export async function insertPayment(tx: Tx, userId: string, request: PayRequest, now: Date) {
  const [inserted] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO payments (
      user_id, session_id, idempotency_key, provider, amount_cents, currency, status,
      raw_payload, created_at
    ) VALUES (
      ${userId}::uuid, ${request.sessionId}::uuid, ${request.idempotencyKey},
      'mock', 999, 'USD', 'succeeded', ${JSON.stringify(request)}::jsonb, ${now}
    )
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id
  `;
  return inserted?.id;
}

export function findPayment(tx: Tx, idempotencyKey: string) {
  return tx.payment.findUniqueOrThrow({
    where: { idempotencyKey },
    select: {
      id: true,
      sessionId: true,
      status: true,
      subscription: { select: { status: true, currentPeriodEnd: true } },
    },
  });
}

export async function extendSubscription(
  tx: Tx,
  userId: string,
  plan: PayRequest["plan"],
  now: Date,
) {
  // 冲突更新在行锁内用最新到期时间续期，不能提前把旧时间读到应用层。
  const [subscription] = await tx.$queryRaw<
    Pick<Subscription, "id" | "status" | "currentPeriodEnd">[]
  >`
    INSERT INTO subscriptions (
      user_id, status, plan, current_period_start, current_period_end, created_at, updated_at
    ) VALUES (
      ${userId}::uuid, 'active', ${plan}, ${now}, ${now}::timestamptz + interval '30 days',
      ${now}, ${now}
    )
    ON CONFLICT (user_id) DO UPDATE SET
      status = 'active',
      plan = EXCLUDED.plan,
      current_period_start = CASE WHEN subscriptions.current_period_end > ${now}
        THEN subscriptions.current_period_start ELSE ${now} END,
      current_period_end = GREATEST(subscriptions.current_period_end, ${now}) + interval '30 days',
      updated_at = ${now}
    RETURNING id, status::text AS status, current_period_end AS "currentPeriodEnd"
  `;
  return subscription;
}

export function linkPayment(tx: Tx, paymentId: string, subscriptionId: string) {
  return tx.payment.update({
    where: { id: paymentId },
    data: { subscriptionId },
    select: { id: true },
  });
}
