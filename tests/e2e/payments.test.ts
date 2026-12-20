import { expect, it, vi } from "vitest";
import { getDb } from "@/server/db";
import * as paymentRepository from "@/server/repositories/payment.repository";
import { payResponseSchema } from "@/shared/schemas/payment";
import { createSession, now, pay, read, setupFixedTime } from "../helpers/funnel";

setupFixedTime();

const db = getDb();
const day = 86_400_000;

function afterDays(start: Date, days: number) {
  return new Date(start.getTime() + days * day);
}

async function successfulPayment(sessionId: string, key: string) {
  return payResponseSchema.parse(await read(await pay(sessionId, key), 200));
}

function ledger(sessionId: string) {
  return db.user.findFirstOrThrow({
    where: { sessions: { some: { id: sessionId } } },
    select: { id: true, subscription: true, payments: { orderBy: { id: "asc" } } },
  });
}

it.each<[string, string, number, string]>([
  ["invalid", "bad-uuid", 422, "VALIDATION_ERROR"],
  ["00000000-0000-4000-8000-000000000001", "missing-session", 404, "SESSION_NOT_FOUND"],
])("rejects session %s without writing a payment", async (id, key, status, code) => {
  const error = await read(await pay(id, key), status);
  expect(error).toMatchObject({ error: { code } });
  if (status === 422) {
    expect(error).toMatchObject({ error: { details: [{ path: "sessionId" }] } });
  }
  expect(await db.payment.count({ where: { idempotencyKey: key } })).toBe(0);
});

it("validates the idempotency key before creating a subscription", async () => {
  const id = await createSession();
  expect(await read(await pay(id, "short"), 422)).toMatchObject({
    error: { code: "VALIDATION_ERROR", details: [{ path: "idempotencyKey" }] },
  });
  expect(await ledger(id)).toMatchObject({ subscription: null, payments: [] });
});

it("accepts payment before submit, links the validated payload and makes retries read-only", async () => {
  const sessionId = await createSession();
  const idempotencyKey = "first-payment";
  const first = await successfulPayment(sessionId, idempotencyKey);
  const end = afterDays(now, 30);
  expect(first).toStrictEqual({
    paymentId: expect.any(String),
    status: "succeeded",
    subscription: { status: "active", currentPeriodEnd: end.toISOString() },
  });
  const before = await ledger(sessionId);
  expect(before.subscription).toMatchObject({
    status: "active",
    plan: "monthly",
    createdAt: now,
    currentPeriodStart: now,
    currentPeriodEnd: end,
  });
  expect(before.payments).toStrictEqual([
    {
      id: first.paymentId,
      sessionId,
      userId: before.id,
      subscriptionId: before.subscription?.id,
      idempotencyKey,
      status: "succeeded",
      provider: "mock",
      amountCents: 999,
      currency: "USD",
      rawPayload: { sessionId, idempotencyKey, plan: "monthly" },
      createdAt: now,
    },
  ]);

  vi.setSystemTime(afterDays(now, 1));
  expect(await successfulPayment(sessionId, idempotencyKey)).toStrictEqual(first);
  expect(await successfulPayment(sessionId.toUpperCase(), idempotencyKey)).toStrictEqual(first);
  expect(await ledger(sessionId)).toStrictEqual(before);
});

it("reports the current canceled status on replay without reactivating the subscription", async () => {
  const sessionId = await createSession();
  const key = "cancel-before-retry";
  const first = await successfulPayment(sessionId, key);
  const { id: userId } = await ledger(sessionId);
  await db.subscription.update({ where: { userId }, data: { status: "canceled" } });
  const before = await ledger(sessionId);
  vi.setSystemTime(afterDays(now, 1));
  expect(await successfulPayment(sessionId, key)).toStrictEqual({
    ...first,
    subscription: { status: "canceled", currentPeriodEnd: afterDays(now, 30).toISOString() },
  });
  expect(await ledger(sessionId)).toStrictEqual(before);
});

it("replays the original payment ID with the current period after a later renewal", async () => {
  const id = await createSession();
  const first = await successfulPayment(id, "period-one");
  const second = await successfulPayment(id, "period-two");
  const before = await ledger(id);
  expect(second.subscription.currentPeriodEnd).toBe(afterDays(now, 60).toISOString());
  expect(await successfulPayment(id, "period-one")).toStrictEqual({
    ...first,
    subscription: second.subscription,
  });
  expect(await ledger(id)).toStrictEqual(before);
});

it("rejects key reuse even for another session of the same user", async () => {
  const first = await createSession();
  const key = "cross-session";
  await successfulPayment(first, key);
  const before = await ledger(first);
  const second = await db.quizSession.create({ data: { userId: before.id } });
  expect(await read(await pay(second.id, key), 409)).toMatchObject({
    error: { code: "IDEMPOTENCY_KEY_REUSED" },
  });
  expect(await ledger(first)).toStrictEqual(before);
});

it("creates one payment and one period for simultaneous same-key callbacks", async () => {
  const id = await createSession();
  const results = await Promise.all(
    Array.from({ length: 4 }, () => successfulPayment(id, "concurrent-retry")),
  );
  for (const response of results) expect(response).toStrictEqual(results[0]);
  expect(await ledger(id)).toMatchObject({
    subscription: { currentPeriodStart: now, currentPeriodEnd: afterDays(now, 30) },
    payments: [{ id: results[0].paymentId }],
  });
});

it("rolls back the payment and extension when the final subscription link fails", async () => {
  const id = await createSession();
  await successfulPayment(id, "original-period");
  const before = await ledger(id);
  const failure = new Error("Failed to link the payment");
  // 只有最后一步注入故障。流水插入和续期都在真实 PostgreSQL 事务中执行。
  const link = vi.spyOn(paymentRepository, "linkPayment").mockRejectedValueOnce(failure);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await read(await pay(id, "retry-after-rollback"), 500)).toStrictEqual({
      error: { code: "INTERNAL_ERROR", message: "服务器内部错误" },
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), failure);
    expect(await ledger(id)).toStrictEqual(before);
  } finally {
    link.mockRestore();
    log.mockRestore();
  }
  const retry = await successfulPayment(id, "retry-after-rollback");
  expect(retry.subscription.currentPeriodEnd).toBe(afterDays(now, 60).toISOString());
  expect((await ledger(id)).payments).toHaveLength(2);
});

it("grants only one subscription when different users race for the same key", async () => {
  const ids = await Promise.all([createSession(), createSession()]);
  const replies = await Promise.all(ids.map((id) => pay(id, "race-across-users")));
  expect(replies.map(({ status }) => status).sort()).toStrictEqual([200, 409]);
  const winner = replies.findIndex(({ status }) => status === 200);
  const success = payResponseSchema.parse(await read(replies[winner], 200));
  expect(await read(replies[1 - winner], 409)).toMatchObject({
    error: { code: "IDEMPOTENCY_KEY_REUSED" },
  });
  expect((await ledger(ids[winner])).payments).toMatchObject([{ id: success.paymentId }]);
  expect(await ledger(ids[1 - winner])).toMatchObject({ payments: [], subscription: null });
});

it.each([0, 1])("restarts a lapsed period when paying %i ms after expiry", async (offset) => {
  const id = await createSession();
  await successfulPayment(id, `old-period-${offset}`);
  const renewal = new Date(afterDays(now, 30).getTime() + offset);
  vi.setSystemTime(renewal);
  await successfulPayment(id, `new-period-${offset}`);
  expect((await ledger(id)).subscription).toMatchObject({
    currentPeriodStart: renewal,
    currentPeriodEnd: afterDays(renewal, 30),
  });
});

for (const existing of [false, true]) {
  it.each([1, 2, 3, 4, 5])(
    `adds exactly 60 days with two concurrent keys (${existing ? "active" : "new"}, round %i)`,
    async (round) => {
      const id = await createSession();
      const key = `two-keys-${existing}-${round}`;
      // 原订阅的起点和毫秒尾数均不同于支付时刻，便于发现先读后写或精度丢失。
      const start = existing ? new Date(now.getTime() - 10 * day - 417) : now;
      const baseEnd = existing ? afterDays(start, 30) : now;
      if (existing) {
        vi.setSystemTime(start);
        await successfulPayment(id, `${key}-initial`);
        vi.setSystemTime(now);
      }
      const responses = await Promise.all([
        successfulPayment(id, `${key}-a`),
        successfulPayment(id, `${key}-b`),
      ]);
      expect(responses[0].paymentId).not.toBe(responses[1].paymentId);
      expect(responses.map((r) => r.subscription.currentPeriodEnd).sort()).toStrictEqual([
        afterDays(baseEnd, 30).toISOString(),
        afterDays(baseEnd, 60).toISOString(),
      ]);
      const { payments, subscription } = await ledger(id);
      expect(subscription).toMatchObject({
        status: "active",
        currentPeriodStart: start,
        currentPeriodEnd: afterDays(baseEnd, 60),
      });
      expect(payments).toHaveLength(existing ? 3 : 2);
      for (const payment of payments) expect(payment.subscriptionId).toBe(subscription?.id);
    },
  );
}
