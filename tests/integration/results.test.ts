import { expect, it, vi } from "vitest";
import { getDb } from "@/server/db";
import * as assessmentRepository from "@/server/repositories/assessment.repository";
import {
  fullResponseSchema,
  previewResponseSchema,
  type Subscription,
} from "@/shared/schemas/result";
import {
  core,
  createSession,
  now,
  patch,
  pay,
  read,
  readySession,
  result,
  setupFixedTime,
  submit,
} from "../helpers/funnel";

setupFixedTime();

const db = getDb();
const visible = {
  bmi: 25.2,
  bmiCategory: "overweight",
  goal: "lose",
  currentWeightKg: 68.5,
  targetWeightKg: 60,
};
const protectedKeys = [
  "projection",
  "dailyCalories",
  "targetDate",
  "weeksToGoal",
  "weeklyRateKg",
  "bmr",
  "tdee",
];

async function expectPreview(body: unknown, sessionId: string) {
  const { locked, ...rest } = previewResponseSchema.parse(body);
  expect(rest.sessionId).toBe(sessionId);
  expect(Object.keys(rest.assessment).sort()).toStrictEqual(Object.keys(visible).sort());
  expect(rest.assessment).toStrictEqual(visible);
  expect(locked.toSorted()).toStrictEqual(protectedKeys.toSorted());
  // §9.3 只排除合法的 locked，其余位置都不能出现受保护字段名或真实日期。
  const serialized = JSON.stringify(rest);
  for (const key of protectedKeys) expect(serialized).not.toContain(key);
  const row = await db.assessment.findUniqueOrThrow({ where: { sessionId } });
  expect(serialized).not.toContain(row.targetDate.toISOString().slice(0, 10));
}

it.each<[string, number, string]>([
  ["invalid", 400, "INVALID_SESSION_ID"],
  ["00000000-0000-4000-8000-000000000001", 404, "SESSION_NOT_FOUND"],
])("checks the session ID on submit and result (%s)", async (id, status, code) => {
  for (const request of [submit, result]) {
    expect(await read(await request(id), status)).toMatchObject({ error: { code } });
  }
});

it("requires submission even if all core answers are already present", async () => {
  const id = await readySession();
  expect(await read(await result(id), 409)).toMatchObject({
    error: { code: "ASSESSMENT_NOT_READY" },
  });
});

it("lists missing fields before cross-field errors and leaves both failures retryable", async () => {
  const id = await createSession();
  async function rejected(code: string, paths: string[]) {
    const session = () => db.quizSession.findUniqueOrThrow({ where: { id } });
    const before = await session();
    const body = await read(await submit(id), 422);
    expect(body).toMatchObject({
      error: {
        code,
        details: expect.arrayContaining(
          paths.map((path) => ({ path, issue: expect.stringMatching(/\S/) })),
        ),
      },
    });
    expect(body).toHaveProperty("error.details.length", paths.length);
    expect(await session()).toStrictEqual(before);
    expect(await db.assessment.count({ where: { sessionId: id } })).toBe(0);
  }

  // 减重目标 70 kg 高于当前 68.5 kg，但必须先报告两道未答题。
  const answers = { sex: core.sex, goal: core.goal, weightKg: 68.5, targetWeightKg: 70 };
  await read(await patch(id, { clientSeq: 1, answers: { ...answers, heightCm: 165 } }), 200);
  await rejected("INCOMPLETE_ANSWERS", ["answers.age", "answers.activityLevel"]);
  await read(await patch(id, { clientSeq: 2, answers: { age: 28, activityLevel: "light" } }), 200);
  await rejected("VALIDATION_ERROR", ["answers.targetWeightKg"]);
  await read(await patch(id, { clientSeq: 3, answers: { targetWeightKg: 60 } }), 200);
  await read(await submit(id), 201);
});

it("returns identical safe previews on first submit, GET and subsequent submit", async () => {
  const id = await readySession();
  const preview = await read(await submit(id), 201);
  await expectPreview(preview, id);
  expect(await read(await result(id), 200)).toStrictEqual(preview);
  expect(await read(await submit(id), 200)).toStrictEqual(preview);

  await read(await pay(id, "unlock-after-submit"), 200);
  const full = fullResponseSchema.parse(await read(await result(id), 200));
  expect(await read(await submit(id), 200)).toStrictEqual(full);
});

it("rolls back completion and the snapshot if the final read fails", async () => {
  const id = await readySession();
  const before = await db.quizSession.findUniqueOrThrow({ where: { id } });
  const cause = new Error("Failed to read the new assessment");
  const lookup = vi.spyOn(assessmentRepository, "findSessionResult").mockRejectedValueOnce(cause);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await read(await submit(id), 500)).toMatchObject({ error: { code: "INTERNAL_ERROR" } });
    expect(log).toHaveBeenCalledWith(expect.any(String), cause);
    expect(await db.quizSession.findUniqueOrThrow({ where: { id } })).toStrictEqual(before);
    expect(await db.assessment.count({ where: { sessionId: id } })).toBe(0);
  } finally {
    lookup.mockRestore();
    log.mockRestore();
  }
  await read(await submit(id), 201);
});

it("round-trips a prepaid assessment with numeric decimals, UTC dates and the original timestamp", async () => {
  const id = await readySession();
  await read(await pay(id, "prepaid-raw-plan"), 200);
  const full = fullResponseSchema.parse(await read(await submit(id), 201));
  const row = await db.assessment.findUniqueOrThrow({
    where: { sessionId: id },
    include: { session: true },
  });
  expect(row.session.status).toBe("completed");
  expect(row.session.completedAt).toEqual(now);
  expect(row.createdAt).toEqual(now);
  expect(row.targetDate.toISOString()).toBe("2027-04-18T00:00:00.000Z");
  // §7.5 示例，8.5 kg ÷ 0.5 kg/周 = 17 周，含第 0 周共 18 点。
  expect(full).toStrictEqual({
    access: "full",
    sessionId: id,
    assessment: {
      ...visible,
      bmr: 1415,
      tdee: 1946,
      dailyCalories: 1450,
      weeklyRateKg: 0.5,
      weeksToGoal: 17,
      targetDate: "2027-04-18",
      projection: Array.from({ length: 18 }, (_, week) => ({
        week,
        date: new Date(Date.UTC(2026, 11, 20 + 7 * week)).toISOString().slice(0, 10),
        weightKg: 68.5 - 0.5 * week,
      })),
      algorithmVersion: "v1",
      computedAt: now.toISOString(),
    },
    subscription: { status: "active", currentPeriodEnd: "2027-01-19T08:00:00.123Z" },
  });
  expect(row.projection).toStrictEqual(full.assessment.projection);
  vi.setSystemTime(now.getTime() + 86_400_000);
  expect(await read(await result(id), 200)).toStrictEqual(full);
  expect(await read(await submit(id), 200)).toStrictEqual(full);
});

it("uses the time at request entry even when the clock changes during async work", async () => {
  const id = await readySession();
  const charge = pay(id, "time-at-entry");
  vi.setSystemTime(now.getTime() + 1000);
  const end = new Date(now.getTime() + 30 * 86_400_000);
  expect(await read(await charge, 200)).toMatchObject({
    subscription: { currentPeriodEnd: end.toISOString() },
  });
  // 请求在到期前 1 ms 进入，处理期间跨过到期点。下一次请求才应降级。
  const entered = new Date(end.getTime() - 1);
  vi.setSystemTime(entered);
  const submission = submit(id);
  vi.setSystemTime(end);
  const full = fullResponseSchema.parse(await read(await submission, 201));
  expect(full.assessment.computedAt).toBe(entered.toISOString());
  expect((await db.quizSession.findUniqueOrThrow({ where: { id } })).completedAt).toEqual(entered);
  await expectPreview(await read(await result(id), 200), id);
});

it("shares access only between sessions of the same user", async () => {
  const id = await readySession();
  const other = await readySession();
  const { userId } = await db.quizSession.findUniqueOrThrow({ where: { id } });
  const sibling = await db.quizSession.create({ data: { userId } });
  await read(await submit(id), 201);
  await read(await submit(other), 201);
  await read(await pay(sibling.id, "pay-on-sibling"), 200);
  const full = fullResponseSchema.parse(await read(await result(id), 200));
  expect(full.sessionId).toBe(id);
  await expectPreview(await read(await result(other), 200), other);
});

it.each<{ status: Subscription["status"]; offset: number }>([
  { status: "active", offset: -1 },
  { status: "active", offset: 0 },
  { status: "expired", offset: 1 },
  { status: "canceled", offset: 1 },
])(
  "rechecks access on GET and repeated submit ($status, $offset ms)",
  async ({ status, offset }) => {
    const id = await readySession();
    await read(await pay(id, "recheck-" + id), 200);
    fullResponseSchema.parse(await read(await submit(id), 201));
    const { userId } = await db.quizSession.findUniqueOrThrow({ where: { id } });
    await db.subscription.update({
      where: { userId },
      data: {
        status,
        currentPeriodStart: new Date(now.getTime() - 86_400_000),
        currentPeriodEnd: new Date(now.getTime() + offset),
      },
    });
    const preview = await read(await result(id), 200);
    await expectPreview(preview, id);
    expect(await read(await submit(id), 200)).toStrictEqual(preview);
  },
);

it.each([
  { projection: [{ week: 0, date: "2026-12-20", weightKg: "68.5" }] },
  { weeklyRateKg: 0.77 },
])("logs and masks corrupt stored plan data even for preview (%#)", async (data) => {
  const id = await readySession();
  await read(await submit(id), 201);
  await db.assessment.update({ where: { sessionId: id }, data });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    for (const request of [result, submit]) {
      expect(await read(await request(id), 500)).toStrictEqual({
        error: { code: "INTERNAL_ERROR", message: "服务器内部错误" },
      });
    }
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
  } finally {
    log.mockRestore();
  }
});
