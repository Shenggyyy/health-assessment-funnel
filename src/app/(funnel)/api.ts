import { z } from "zod";
import { apiErrorSchema, type ApiErrorBody } from "@/shared/schemas/api-error";
import { payResponseSchema } from "@/shared/schemas/payment";
import type { PatchAnswers } from "@/shared/schemas/requests";
import { fullResponseSchema, previewResponseSchema } from "@/shared/schemas/result";
import {
  createdSessionSchema,
  patchResponseSchema,
  sessionIdSchema,
  sessionSchema,
} from "@/shared/schemas/session";

const resultSchema = z.discriminatedUnion("access", [previewResponseSchema, fullResponseSchema]);
export type Result = z.infer<typeof resultSchema>;

const serviceMessage = "服务异常，请稍后重试。";
const messages: Record<ApiErrorBody["code"], string> = {
  INVALID_JSON: "请求格式有误，请重试。",
  INVALID_SESSION_ID: "测评记录无效，请重新开始。",
  SESSION_NOT_FOUND: "未找到这份测评，请重新开始。",
  SESSION_COMPLETED: "测评已经提交。",
  ASSESSMENT_NOT_READY: "测评尚未提交。",
  IDEMPOTENCY_KEY_REUSED: "这次模拟支付与当前测评不符。",
  PAYLOAD_TOO_LARGE: "提交的内容过多，请检查后重试。",
  UNSUPPORTED_MEDIA_TYPE: "请求格式有误，请重试。",
  VALIDATION_ERROR: "请检查填写的内容。",
  INCOMPLETE_ANSWERS: "请先完成所有必答题。",
  INTERNAL_ERROR: serviceMessage,
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: NonNullable<ApiErrorBody["details"]> = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function invalidResponse() {
  return new ApiError(502, "INVALID_RESPONSE", serviceMessage);
}

async function request<T extends z.ZodType>(
  url: string,
  schema: T,
  method: "GET" | "PATCH" | "POST" = "GET",
  body?: unknown,
): Promise<z.output<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(url, {
      method,
      signal: controller.signal,
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    payload = await response.json();
  } catch (cause) {
    if (controller.signal.aborted) throw new ApiError(0, "TIMEOUT", "请求超时，请重试。");
    if (cause instanceof SyntaxError) throw invalidResponse();
    throw new ApiError(0, "NETWORK_ERROR", "连接失败，请检查网络后重试。");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(payload);
    if (!parsed.success) throw invalidResponse();
    const { code, details } = parsed.data.error;
    if (response.status >= 500)
      throw new ApiError(response.status, "INTERNAL_ERROR", serviceMessage);
    // 跨字段校验会提供中文原因，Zod 的默认英文提示不直接进入界面。
    const localized = details?.map(({ path, issue }) => ({
      path,
      issue: /\p{Script=Han}/u.test(issue) ? issue : messages[code],
    }));
    throw new ApiError(response.status, code, messages[code], localized);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw invalidResponse();
  return parsed.data;
}

function sessionUrl(id: string) {
  if (!sessionIdSchema.safeParse(id).success) {
    throw new ApiError(400, "INVALID_SESSION_ID", messages.INVALID_SESSION_ID);
  }
  return `/api/sessions/${id}`;
}

function checkSession(id: string, received: string) {
  if (received.toLowerCase() !== id.toLowerCase()) throw invalidResponse();
}

export function createSession() {
  return request("/api/sessions", createdSessionSchema, "POST");
}

export async function getSession(id: string) {
  const session = await request(sessionUrl(id), sessionSchema);
  checkSession(id, session.sessionId);
  return session;
}

export async function patchAnswers(id: string, body: PatchAnswers) {
  const saved = await request(`${sessionUrl(id)}/answers`, patchResponseSchema, "PATCH", body);
  checkSession(id, saved.session.sessionId);
  return saved;
}

export async function submit(id: string) {
  const result = await request(`${sessionUrl(id)}/submit`, resultSchema, "POST");
  checkSession(id, result.sessionId);
  return result;
}

export async function getResult(id: string) {
  const result = await request(`${sessionUrl(id)}/result`, resultSchema);
  checkSession(id, result.sessionId);
  return result;
}

export function pay(sessionId: string, idempotencyKey: string) {
  return request("/api/pay", payResponseSchema, "POST", {
    sessionId,
    idempotencyKey,
    plan: "monthly",
  });
}
