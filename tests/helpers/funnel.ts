import { afterEach, beforeEach, expect, vi } from "vitest";
import { POST as create } from "@/app/api/sessions/route";
import { PATCH } from "@/app/api/sessions/[sessionId]/answers/route";
import { POST as submitAssessment } from "@/app/api/sessions/[sessionId]/submit/route";
import { GET } from "@/app/api/sessions/[sessionId]/result/route";
import { POST as payCallback } from "@/app/api/pay/route";
import type { CoreAnswers } from "@/shared/schemas/answers";
import type { PatchAnswers } from "@/shared/schemas/requests";
import { createdSessionSchema } from "@/shared/schemas/session";

export const now = new Date("2026-12-20T08:00:00.123Z");
export const core: CoreAnswers = {
  sex: "female",
  goal: "lose",
  activityLevel: "light",
  age: 28,
  heightCm: 165,
  weightKg: 68.5,
  targetWeightKg: 60,
};

export function setupFixedTime() {
  beforeEach(() => {
    // pg 和 Prisma 的超时仍使用真实定时器。
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
}

const url = "http://localhost/api/sessions";
const context = (sessionId: string) => ({ params: Promise.resolve({ sessionId }) });

export async function read(response: Response, status: number): Promise<unknown> {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toContain("no-store");
  return response.json();
}

export async function createSession() {
  const response = await create(new Request(url, { method: "POST" }));
  return createdSessionSchema.parse(await read(response, 201)).sessionId;
}

export function patch(id: string, body: PatchAnswers) {
  const request = new Request(`${url}/${id}/answers`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(request, context(id));
}

export async function readySession() {
  const id = await createSession();
  await read(await patch(id, { clientSeq: 1, currentStep: 7, answers: core }), 200);
  return id;
}

export function submit(id: string) {
  return submitAssessment(new Request(`${url}/${id}/submit`, { method: "POST" }), context(id));
}

export function result(id: string) {
  return GET(new Request(`${url}/${id}/result`), context(id));
}

export function pay(sessionId: string, idempotencyKey: string) {
  return payCallback(
    new Request("http://localhost/api/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, idempotencyKey }),
    }),
  );
}
