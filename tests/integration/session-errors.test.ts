import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/sessions/route";
import { GET } from "@/app/api/sessions/[sessionId]/route";
import { PATCH } from "@/app/api/sessions/[sessionId]/answers/route";
import { getDb } from "@/server/db";
import { createdSessionSchema } from "@/shared/schemas/session";

const url = "http://localhost/api/sessions";
const jsonHeaders = { "Content-Type": "application/json" };
const validPatch = JSON.stringify({ clientSeq: 1, answers: { age: 28 } });
const limit = 16 * 1024;

async function createSessionId() {
  const response = await POST(new Request(url, { method: "POST" }));
  expect(response.status).toBe(201);
  return createdSessionSchema.parse(await response.json()).sessionId;
}

function get(sessionId: string) {
  return GET(new Request(`${url}/${sessionId}`), { params: Promise.resolve({ sessionId }) });
}

function patch(sessionId: string, body: BodyInit, headers: HeadersInit = jsonHeaders) {
  // Node 要求流式请求携带 duplex，DOM 的 RequestInit 类型未声明该字段。
  const init: RequestInit & { duplex: "half" } = { method: "PATCH", headers, body, duplex: "half" };
  const request = new Request(`${url}/${sessionId}/answers`, init);
  return PATCH(request, { params: Promise.resolve({ sessionId }) });
}

async function expectError(response: Response, status: number, code: string, path?: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const payload: unknown = await response.json();
  expect(payload).toMatchObject({ error: { code, message: expect.stringMatching(/\S/) } });
  if (status === 422) {
    const detail = { path: path ?? expect.any(String), issue: expect.stringMatching(/\S/) };
    expect(payload).toMatchObject({ error: { details: expect.arrayContaining([detail]) } });
  }
}

it.each<[string, number, string]>([
  ["bad-id", 400, "INVALID_SESSION_ID"],
  ["00000000-0000-4000-8000-000000000001", 404, "SESSION_NOT_FOUND"],
])(
  "GET and PATCH distinguish invalid and missing sessions (%s)",
  async (sessionId, status, code) => {
    await expectError(await get(sessionId), status, code);
    await expectError(await patch(sessionId, validPatch), status, code);
  },
);

describe("POST sessions", () => {
  it("treats a zero-byte stream as no body even without a JSON media type", async () => {
    const response = await POST(new Request(url, { method: "POST", body: "" }));
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(createdSessionSchema.safeParse(await response.json()).success).toBe(true);
  });

  it.each<[string, string, number, string]>([
    ["text/plain", "{}", 415, "UNSUPPORTED_MEDIA_TYPE"],
    ["application/json", "{}".padEnd(limit + 1), 413, "PAYLOAD_TOO_LARGE"],
    ["application/json", "{", 400, "INVALID_JSON"],
    ["application/json", "null", 422, "VALIDATION_ERROR"],
    ["application/json", "[]", 422, "VALIDATION_ERROR"],
    ["application/json", '{"userId":"other"}', 422, "VALIDATION_ERROR"],
  ])("rejects body %# without creating a user or session", async (type, body, status, code) => {
    const db = getDb();
    const users = await db.user.count();
    const sessions = await db.quizSession.count();
    const request = new Request(url, { method: "POST", headers: { "Content-Type": type }, body });
    await expectError(await POST(request), status, code);
    expect(await db.user.count()).toBe(users);
    expect(await db.quizSession.count()).toBe(sessions);
  });
});

describe("PATCH answers", () => {
  it.each([
    { invalid: { unknown: 5 }, path: "answers.unknown" },
    { invalid: { weightKg: "68.5" }, path: "answers.weightKg" },
    { invalid: { focusAreas: ["legs", "none"] }, path: "answers.focusAreas" },
  ])("rejects $invalid without saving the valid part of the request", async ({ invalid, path }) => {
    const id = await createSessionId();
    const body = JSON.stringify({ clientSeq: 1, currentStep: 4, answers: { age: 28, ...invalid } });
    await expectError(await patch(id, body), 422, "VALIDATION_ERROR", path);
    const restored = await get(id);
    expect(restored.status).toBe(200);
    expect(await restored.json()).toStrictEqual({
      sessionId: id,
      status: "in_progress",
      currentStep: 0,
      maxClientSeq: 0,
      answers: {},
      completedAt: null,
    });
  });

  it.each(["text/plain", "application/json-patch+json", null])(
    "checks the media type before JSON syntax (%s)",
    async (type) => {
      const headers = new Headers();
      if (type) headers.set("Content-Type", type);
      const response = await patch(await createSessionId(), new TextEncoder().encode("{"), headers);
      await expectError(response, 415, "UNSUPPORTED_MEDIA_TYPE");
    },
  );

  it.each(["", "{"])("rejects malformed JSON %j", async (body) => {
    await expectError(await patch(await createSessionId(), body), 400, "INVALID_JSON");
  });

  it("cancels the stream as soon as a chunk pushes the actual size over 16 KiB", async () => {
    const cancel = vi.fn();
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls++;
          if (pulls > 2) throw new Error("Read past the first oversized chunk");
          controller.enqueue(new Uint8Array(pulls === 1 ? limit : 1));
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    await expectError(await patch(await createSessionId(), stream), 413, "PAYLOAD_TOO_LARGE");
    expect(pulls).toBe(2);
    expect(cancel).toHaveBeenCalledOnce();
  });

  function chunks(text: string) {
    const bytes = new TextEncoder().encode(text);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, limit / 2));
        controller.enqueue(bytes.subarray(limit / 2));
        controller.close();
      },
    });
  }

  it("accepts exactly 16 KiB without Content-Length and ignores media type casing", async () => {
    const response = await patch(await createSessionId(), chunks(validPatch.padEnd(limit)), {
      "Content-Type": "Application/JSON; charset=utf-8",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      applied: ["age"],
      session: { answers: { age: 28 } },
    });
  });

  it.each([null, "2"])("counts actual UTF-8 bytes with Content-Length %s", async (length) => {
    // 「界」占 3 字节，字符数比上限少 1，实际比上限多 1 字节。必须先于 Zod 返回 413。
    const text = '{"clientSeq":1,"answers":{"age":"界"}}'.padEnd(limit - 1);
    expect(Buffer.byteLength(text)).toBe(limit + 1);
    const headers = new Headers(jsonHeaders);
    if (length) headers.set("Content-Length", length);
    await expectError(
      await patch(await createSessionId(), chunks(text), headers),
      413,
      "PAYLOAD_TOO_LARGE",
    );
  });
});

it("rolls back the entire PATCH when its post-write snapshot contains corrupt data", async () => {
  const id = await createSessionId();
  const db = getDb();
  // 让回读时的单题校验失败。此时新答案和进度都已写入，但事务尚未提交。
  await db.quizAnswer.create({
    data: { sessionId: id, questionKey: "weightKg", value: "invalid stored value", clientSeq: 1 },
  });
  const rows = () =>
    db.quizSession.findUniqueOrThrow({ where: { id }, include: { answers: true } });
  const before = await rows();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const response = await patch(
      id,
      JSON.stringify({
        clientSeq: 2,
        currentStep: 4,
        answers: { sex: "female", age: 28 },
      }),
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toStrictEqual({
      error: { code: "INTERNAL_ERROR", message: "服务器内部错误" },
    });
    expect(log).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
    expect(await rows()).toStrictEqual(before);
  } finally {
    log.mockRestore();
  }
});
