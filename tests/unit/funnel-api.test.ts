import { afterEach, expect, it, vi } from "vitest";
import { getResult, getSession, patchAnswers, pay, submit } from "@/app/(funnel)/api";

const sessionId = "00000000-0000-4000-8000-000000000001";
const session = {
  sessionId,
  status: "in_progress",
  currentStep: 4,
  maxClientSeq: 7,
  answers: { age: 28 },
  completedAt: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps the caller's clientSeq and treats ignored answers as a successful save", async () => {
  const saved = { applied: [], ignored: ["age"], session };
  const send = vi.fn().mockResolvedValue(Response.json(saved));
  vi.stubGlobal("fetch", send);
  const body = { clientSeq: 7, currentStep: 4, answers: { age: 28 } };
  expect(await patchAnswers(sessionId, body)).toStrictEqual(saved);
  expect(send).toHaveBeenCalledWith(
    `/api/sessions/${sessionId}/answers`,
    expect.objectContaining({
      method: "PATCH",
      cache: "no-store",
      body: JSON.stringify(body),
    }),
  );
});

it("rejects a valid response for a different session", async () => {
  vi.stubGlobal("fetch", async () => Response.json(session));
  await expect(getSession("00000000-0000-4000-8000-000000000002")).rejects.toMatchObject({
    code: "INVALID_RESPONSE",
  });
});

it("preserves error paths and Chinese goal guidance, hiding Zod diagnostics", async () => {
  const error = {
    code: "VALIDATION_ERROR",
    message: "请求字段校验失败",
    details: [
      { path: "answers.weightKg", issue: "Invalid input: expected number" },
      { path: "answers.targetWeightKg", issue: "增重时目标 BMI 必须低于 25" },
    ],
  };
  vi.stubGlobal("fetch", async () => Response.json({ error }, { status: 422 }));
  await expect(submit(sessionId)).rejects.toMatchObject({
    status: 422,
    code: "VALIDATION_ERROR",
    details: [{ path: "answers.weightKg", issue: "请检查填写的内容。" }, error.details[1]],
  });
});

it.each([
  new Response("<html>bad gateway</html>", { status: 502 }),
  Response.json({ access: "full", sessionId }),
  Response.json(
    { error: { code: "SESSION_NOT_FOUND", message: "missing", extra: 1 } },
    { status: 404 },
  ),
  Response.json(
    { error: { code: "INTERNAL_ERROR", message: "internal details" } },
    { status: 500 },
  ),
])("shows a safe service message for malformed or unavailable responses (%#)", async (response) => {
  vi.stubGlobal("fetch", async () => response);
  await expect(getResult(sessionId)).rejects.toMatchObject({ message: "服务异常，请稍后重试。" });
});

it("does not retry or create a new payment key on network failure", async () => {
  const send = vi.fn().mockRejectedValue(new TypeError("failed to fetch"));
  vi.stubGlobal("fetch", send);
  await expect(pay(sessionId, "payment-retry")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "/api/pay",
    expect.objectContaining({
      body: JSON.stringify({ sessionId, idempotencyKey: "payment-retry", plan: "monthly" }),
    }),
  );
});

it("aborts a stalled request after 12 seconds", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  const pending = expect(getSession(sessionId)).rejects.toMatchObject({ code: "TIMEOUT" });
  await vi.advanceTimersByTimeAsync(12_000);
  await pending;
});
