import { expect, it } from "vitest";
import { z } from "zod";
import { POST } from "@/app/api/sessions/route";
import { GET } from "@/app/api/sessions/[sessionId]/route";
import { PATCH } from "@/app/api/sessions/[sessionId]/answers/route";
import { getDb } from "@/server/db";
import type { PatchAnswers } from "@/shared/schemas/requests";
import { createdSessionSchema, patchResponseSchema, sessionSchema } from "@/shared/schemas/session";

const url = "http://localhost/api/sessions";
const db = getDb();

async function read(response: Response, status: number): Promise<unknown> {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toContain("no-store");
  return response.json();
}

async function createSession(body?: string) {
  const request = new Request(url, {
    method: "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body,
  });
  const result = createdSessionSchema.parse(await read(await POST(request), 201));
  const sessionId = z.uuidv4().parse(result.sessionId);
  expect(result).toStrictEqual({
    sessionId,
    status: "in_progress",
    currentStep: 0,
    maxClientSeq: 0,
    answers: {},
  });
  return sessionId;
}

async function getSession(sessionId: string) {
  const response = await GET(new Request(`${url}/${sessionId}`), {
    params: Promise.resolve({ sessionId }),
  });
  return sessionSchema.parse(await read(response, 200));
}

function patch(sessionId: string, body: PatchAnswers) {
  const request = new Request(`${url}/${sessionId}/answers`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return PATCH(request, { params: Promise.resolve({ sessionId }) });
}

async function save(sessionId: string, body: PatchAnswers) {
  return patchResponseSchema.parse(await read(await patch(sessionId, body), 200));
}

function inProgress(
  sessionId: string,
  currentStep: number,
  maxClientSeq: number,
  answers: PatchAnswers["answers"],
) {
  return {
    sessionId,
    status: "in_progress",
    currentStep,
    maxClientSeq,
    answers,
    completedAt: null,
  };
}

it("creates separate users and empty sessions for no body and {}", async () => {
  const first = await createSession();
  const second = await createSession("{}");
  const rows = await db.quizSession.findMany({ where: { id: { in: [first, second] } } });
  expect(rows).toHaveLength(2);
  expect(rows[0].userId).not.toBe(rows[1].userId);
  expect(await getSession(first)).toStrictEqual(inProgress(first, 0, 0, {}));
  expect(await getSession(second)).toStrictEqual(inProgress(second, 0, 0, {}));
});

it("returns each post-write snapshot and restores all answers with their JSON types", async () => {
  const id = await createSession();
  const steps: PatchAnswers[] = [
    {
      clientSeq: 1,
      currentStep: 3,
      answers: { sex: "female", goal: "lose", activityLevel: "light" },
    },
    { clientSeq: 2, currentStep: 6, answers: { age: 28, heightCm: 165, weightKg: 68.5 } },
    { clientSeq: 3, currentStep: 8, answers: { targetWeightKg: 60, focusAreas: ["arms", "legs"] } },
    { clientSeq: 4, answers: { weightKg: 68.3 } },
    { clientSeq: 5, currentStep: 0, answers: { age: 29 } },
  ];
  let expected = inProgress(id, 0, 0, {});
  for (const step of steps) {
    const result = await save(id, step);
    expected = inProgress(id, step.currentStep ?? expected.currentStep, step.clientSeq, {
      ...expected.answers,
      ...step.answers,
    });
    expect(result.applied.toSorted()).toStrictEqual(Object.keys(step.answers).sort());
    expect(result.ignored).toStrictEqual([]);
    expect(result.session).toStrictEqual(expected);
    expect(await getSession(id)).toStrictEqual(expected);
  }
});

it("stores all eight answers at the int4 sequence limit", async () => {
  const id = await createSession();
  const body: PatchAnswers = {
    clientSeq: 2_147_483_647,
    currentStep: 8,
    answers: {
      sex: "other",
      goal: "maintain",
      activityLevel: "active",
      age: 80,
      heightCm: 180.1,
      weightKg: 70.1,
      targetWeightKg: 68.3,
      focusAreas: ["none"],
    },
  };
  const result = await save(id, body);
  expect(result.applied.toSorted()).toStrictEqual(Object.keys(body.answers).sort());
  expect(result.ignored).toStrictEqual([]);
  expect(result.session).toStrictEqual(inProgress(id, 8, body.clientSeq, body.answers));
  expect(await getSession(id)).toStrictEqual(result.session);
});

it("applies a late seq 2 only to a question older than 2 and keeps seq 3 progress", async () => {
  const id = await createSession();
  await save(id, { clientSeq: 1, currentStep: 1, answers: { sex: "male" } });
  await save(id, { clientSeq: 3, currentStep: 4, answers: { age: 30 } });
  const result = await save(id, {
    clientSeq: 2,
    currentStep: 2,
    answers: { age: 28, sex: "other" },
  });
  const session = inProgress(id, 4, 3, { sex: "other", age: 30 });
  expect(result).toStrictEqual({ applied: ["sex"], ignored: ["age"], session });
  expect(await getSession(id)).toStrictEqual(session);
});

it("ignores both an exact retry and a conflicting value at the same seq without writes", async () => {
  const id = await createSession();
  const body = { clientSeq: 7, currentStep: 4, answers: { age: 28 } };
  const session = inProgress(id, 4, 7, { age: 28 });
  const readRows = () =>
    db.quizSession.findUniqueOrThrow({ where: { id }, include: { answers: true } });
  expect(await save(id, body)).toStrictEqual({ applied: ["age"], ignored: [], session });
  const before = await readRows();
  for (const retry of [body, { ...body, currentStep: 6, answers: { age: 31 } }]) {
    expect(await save(id, retry)).toStrictEqual({ applied: [], ignored: ["age"], session });
    expect(await readRows()).toStrictEqual(before);
  }
});

it("refreshes progress and answer timestamps at the same transaction time", async () => {
  const id = await createSession();
  await save(id, { clientSeq: 1, answers: { age: 28 } });
  // 固定旧值，避免依赖两次写入之间的毫秒差。PostgreSQL 的 now() 在同一事务内不变。
  const updatedAt = new Date(0);
  await db.quizSession.update({ where: { id }, data: { updatedAt } });
  await db.quizAnswer.updateMany({ where: { sessionId: id }, data: { updatedAt } });
  await save(id, { clientSeq: 2, currentStep: 5, answers: { age: 29, heightCm: 165 } });
  const session = await db.quizSession.findUniqueOrThrow({
    where: { id },
    include: { answers: true },
  });
  expect(session.updatedAt.getTime()).toBeGreaterThan(updatedAt.getTime());
  expect(session.answers).toHaveLength(2);
  for (const answer of session.answers) expect(answer.updatedAt).toEqual(session.updatedAt);
});

it("keeps every concurrent answer to distinct questions and takes the highest seq's step", async () => {
  const id = await createSession();
  const writes: PatchAnswers[] = [
    { clientSeq: 4, currentStep: 5, answers: { heightCm: 165 } },
    { clientSeq: 1, currentStep: 1, answers: { sex: "male" } },
    { clientSeq: 3, currentStep: 8, answers: { focusAreas: ["back"] } },
    { clientSeq: 2, currentStep: 4, answers: { age: 30 } },
  ];
  const results = await Promise.all(writes.map((write) => save(id, write)));
  for (const [i, result] of results.entries()) {
    expect(result.applied).toStrictEqual(Object.keys(writes[i].answers));
    expect(result.ignored).toStrictEqual([]);
    expect(result.session.answers).toMatchObject(writes[i].answers);
  }
  // 每个加锁事务多写一道题。若解锁后才回读，可能有两个响应看到同一份较晚的快照。
  const sizes = results.map(({ session }) => Object.keys(session.answers).length);
  expect(sizes.toSorted()).toStrictEqual([1, 2, 3, 4]);
  expect(await getSession(id)).toStrictEqual(
    inProgress(id, 5, 4, { heightCm: 165, sex: "male", focusAreas: ["back"], age: 30 }),
  );
});

// 固定十种发起顺序便于复现，最大序号在每个位置都出现两次。数据库实际获得锁的顺序不作假设。
const orders = [
  [5, 2, 4, 1, 3],
  [2, 5, 1, 3, 4],
  [4, 2, 5, 3, 1],
  [1, 4, 3, 5, 2],
  [3, 1, 4, 2, 5],
  [5, 1, 3, 4, 2],
  [3, 5, 4, 2, 1],
  [1, 3, 5, 2, 4],
  [2, 3, 1, 5, 4],
  [4, 2, 1, 3, 5],
];

it.each(orders.map((order) => ({ order })))(
  "keeps the highest seq for concurrent edits to age, order $order",
  async ({ order }) => {
    const id = await createSession();
    const results = await Promise.all(
      order.map((seq) =>
        save(id, { clientSeq: seq, currentStep: seq, answers: { age: 20 + seq } }),
      ),
    );
    for (const [index, { session, applied, ignored }] of results.entries()) {
      const seq = order[index];
      const max = session.maxClientSeq;
      expect(max).toBeGreaterThanOrEqual(seq);
      expect(session).toStrictEqual(inProgress(id, max, max, { age: 20 + max }));
      expect(applied).toStrictEqual(max === seq ? ["age"] : []);
      expect(ignored).toStrictEqual(max === seq ? [] : ["age"]);
    }
    expect(await getSession(id)).toStrictEqual(inProgress(id, 5, 5, { age: 25 }));
    expect(await db.quizAnswer.findMany({ where: { sessionId: id } })).toMatchObject([
      { questionKey: "age", clientSeq: 5, value: 25 },
    ]);
  },
);

async function markCompleted(sessionId: string, completedAt: Date) {
  await db.quizSession.update({
    where: { id: sessionId },
    data: { status: "completed", completedAt },
  });
}

it("rejects PATCH after completion and preserves answers, progress and completion time", async () => {
  const id = await createSession();
  await save(id, { clientSeq: 1, currentStep: 4, answers: { age: 28 } });
  const completedAt = new Date("2026-12-20T08:00:00.000Z");
  await markCompleted(id, completedAt);
  const response = await patch(id, {
    clientSeq: 2,
    currentStep: 5,
    answers: { age: 29, heightCm: 165 },
  });
  expect(await read(response, 409)).toMatchObject({
    error: { code: "SESSION_COMPLETED", message: expect.stringMatching(/\S/) },
  });
  expect(await getSession(id)).toStrictEqual({
    ...inProgress(id, 4, 1, { age: 28 }),
    status: "completed",
    completedAt: completedAt.toISOString(),
  });
});
