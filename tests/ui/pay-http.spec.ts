import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import type { ZodType } from "zod";
import { apiErrorSchema, type ApiErrorBody } from "../../src/shared/schemas/api-error";
import { payResponseSchema } from "../../src/shared/schemas/payment";
import { fullResponseSchema, previewResponseSchema } from "../../src/shared/schemas/result";
import {
  createdSessionSchema,
  patchResponseSchema,
  sessionSchema,
} from "../../src/shared/schemas/session";

const visible = {
  bmi: 25.2,
  bmiCategory: "overweight",
  goal: "lose",
  currentWeightKg: 68.5,
  targetWeightKg: 60,
};
const protectedFields = [
  "targetDate",
  "weeksToGoal",
  "dailyCalories",
  "bmr",
  "tdee",
  "weeklyRateKg",
  "projection",
];

async function read<T>(response: APIResponse, status: number, schema: ZodType<T>) {
  expect(response.status(), response.url()).toBe(status);
  expect(response.headers()["content-type"]).toMatch(/^application\/json(?:;|$)/i);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const raw = await response.text();
  return { raw, body: schema.parse(JSON.parse(raw)) };
}

async function createSession(request: APIRequestContext) {
  const { body } = await read(await request.post("/api/sessions"), 201, createdSessionSchema);
  return body.sessionId;
}

function checkPreview(raw: string, targetDate: string) {
  // 在 HTTP 原文中只移除 locked 这一项，避免重新序列化掩盖重复键等泄露。
  // 严格 schema 已确认数组只含固定枚举字符串。
  const outsideLocked = raw.replace(/"locked"\s*:\s*\[[^\]]*\]/u, "");
  expect(outsideLocked).not.toBe(raw);
  for (const name of protectedFields) expect(outsideLocked).not.toContain(name);
  expect(outsideLocked).not.toContain(targetDate);
}

test("HTTP 分批保存与恢复 → 提交与预览 → POST /pay → 完整结果", async ({ request }) => {
  const sessionId = await createSession(request);
  const url = `/api/sessions/${sessionId}`;
  const first = { sex: "female", goal: "lose", activityLevel: "light", age: 28 };
  const last = { heightCm: 165, weightKg: 68.5, targetWeightKg: 60, focusAreas: ["belly"] };
  for (const data of [
    { clientSeq: 1, currentStep: 4, answers: first },
    { clientSeq: 2, currentStep: 8, answers: last },
  ]) {
    const { body } = await read(
      await request.patch(`${url}/answers`, { data }),
      200,
      patchResponseSchema,
    );
    expect(body.applied.toSorted()).toEqual(Object.keys(data.answers).sort());
    expect(body.ignored).toEqual([]);
    expect(body.session.currentStep).toBe(data.currentStep);
    expect(body.session.maxClientSeq).toBe(data.clientSeq);
  }
  const restored = await read(await request.get(url), 200, sessionSchema);
  expect(restored.body).toStrictEqual({
    sessionId,
    status: "in_progress",
    currentStep: 8,
    maxClientSeq: 2,
    completedAt: null,
    answers: { ...first, ...last },
  });

  const submit = await read(await request.post(`${url}/submit`), 201, previewResponseSchema);
  const preview = await read(await request.get(`${url}/result`), 200, previewResponseSchema);
  expect(submit.body).toStrictEqual(preview.body);
  expect(preview.body.sessionId).toBe(sessionId);
  expect(preview.body.assessment).toStrictEqual(visible);
  expect(preview.body.locked.toSorted()).toEqual(protectedFields.toSorted());

  const { body: completed } = await read(await request.get(url), 200, sessionSchema);
  expect(completed.status).toBe("completed");
  if (!completed.completedAt) throw new Error("已完成的会话缺少提交时间");
  // 按服务端提交时间计算 UTC 日期，避免测试机时区及跨午夜造成偏差。
  const target = new Date(completed.completedAt);
  target.setUTCDate(target.getUTCDate() + 17 * 7);
  const targetDate = target.toISOString().slice(0, 10);

  // 禁止跟随 3xx，防止重定向到 /api/pay 也被当成内部重写成功。
  const data = { sessionId, idempotencyKey: randomUUID(), plan: "monthly" };
  const payment = await read(
    await request.post("/pay", { data, maxRedirects: 0 }),
    200,
    payResponseSchema,
  );
  const { body: full } = await read(await request.get(`${url}/result`), 200, fullResponseSchema);
  expect(full.sessionId).toBe(sessionId);
  expect(full.subscription).toStrictEqual(payment.body.subscription);
  expect(full.assessment).toMatchObject({
    ...visible,
    bmr: 1415,
    tdee: 1946,
    dailyCalories: 1450,
    weeklyRateKg: 0.5,
    weeksToGoal: 17,
    computedAt: completed.completedAt,
    targetDate,
  });
  expect(full.assessment.projection).toHaveLength(18);
  expect(full.assessment.projection.at(-1)).toStrictEqual({
    week: 17,
    date: targetDate,
    weightKg: 60,
  });
  checkPreview(submit.raw, full.assessment.targetDate);
  checkPreview(preview.raw, full.assessment.targetDate);
});

test("先 POST /pay 再用 /api/pay 重放，同一笔支付不重复续期", async ({ request }) => {
  const data = { sessionId: await createSession(request), idempotencyKey: randomUUID() };
  const first = await read(
    await request.post("/pay", { data, maxRedirects: 0 }),
    200,
    payResponseSchema,
  );
  const replay = await read(
    await request.post("/api/pay", { data, maxRedirects: 0 }),
    200,
    payResponseSchema,
  );
  expect(first.body.subscription.status).toBe("active");
  expect(replay.body).toStrictEqual(first.body);
});

async function checkError(response: APIResponse, status: number, code: ApiErrorBody["code"]) {
  const { body } = await read(response, status, apiErrorSchema);
  expect(body.error.code).toBe(code);
  return body.error;
}

test("POST /pay 非法 JSON 返回 400", async ({ request }) => {
  const response = await request.post("/pay", {
    maxRedirects: 0,
    headers: { "Content-Type": "application/json" },
    // 直接发送字节，避免 Playwright 将非法 JSON 文本编码为合法字符串。
    data: Buffer.from("{"),
  });
  await checkError(response, 400, "INVALID_JSON");
});

test("POST /pay 错误媒体类型返回 415", async ({ request }) => {
  const response = await request.post("/pay", {
    maxRedirects: 0,
    headers: { "Content-Type": "text/plain" },
    data: JSON.stringify({ sessionId: randomUUID(), idempotencyKey: randomUUID() }),
  });
  await checkError(response, 415, "UNSUPPORTED_MEDIA_TYPE");
});

test("POST /pay 不存在的会话返回 404", async ({ request }) => {
  const data = { sessionId: randomUUID(), idempotencyKey: randomUUID() };
  const response = await request.post("/pay", { data, maxRedirects: 0 });
  await checkError(response, 404, "SESSION_NOT_FOUND");
});

test("POST /pay 非法幂等键返回 422 和字段路径", async ({ request }) => {
  const data = { sessionId: await createSession(request), idempotencyKey: "short" };
  const response = await request.post("/pay", { data, maxRedirects: 0 });
  const error = await checkError(response, 422, "VALIDATION_ERROR");
  expect(error.details?.map(({ path }) => path)).toEqual(["idempotencyKey"]);
});

test("POST /pay 同一幂等键用于另一个会话返回 409", async ({ request }) => {
  const idempotencyKey = randomUUID();
  const first = { sessionId: await createSession(request), idempotencyKey };
  const other = { sessionId: await createSession(request), idempotencyKey };
  await read(await request.post("/pay", { data: first, maxRedirects: 0 }), 200, payResponseSchema);
  const response = await request.post("/pay", { data: other, maxRedirects: 0 });
  await checkError(response, 409, "IDEMPOTENCY_KEY_REUSED");
});

test("GET /pay 返回 405 和空响应体", async ({ request }) => {
  const response = await request.get("/pay", { maxRedirects: 0 });
  expect(response.status()).toBe(405);
  expect(await response.body()).toHaveLength(0);
});
