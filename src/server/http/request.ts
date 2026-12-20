import type { z } from "zod";
import { sessionParamsSchema, type SessionParams } from "@/shared/schemas/session";
import { AppError } from "./errors";

const maxBytes = 16 * 1024;

export type SessionContext = { params: Promise<SessionParams> };

export function parseSessionId(params: unknown): string {
  const result = sessionParamsSchema.safeParse(params);
  if (!result.success) throw new AppError("INVALID_SESSION_ID");
  return result.data.sessionId;
}

async function readBody(request: Request, allowEmpty: boolean) {
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  const isJson = mediaType === "application/json";
  if (!allowEmpty && !isJson) throw new AppError("UNSUPPORTED_MEDIA_TYPE");
  if (!request.body) return new Uint8Array();

  // 空 POST 也可能以零字节流到达。以实际字节数为准，不信任 Content-Length。
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, size);
      if (!value.byteLength) continue;
      if (!isJson || size + value.byteLength > maxBytes) {
        // 不等待上游清理，取消失败也不应覆盖原本的 413/415。
        void reader.cancel().catch(() => undefined);
        throw new AppError(isJson ? "PAYLOAD_TOO_LARGE" : "UNSUPPORTED_MEDIA_TYPE");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
  { allowEmpty = false } = {},
): Promise<z.output<T>> {
  const bytes = await readBody(request, allowEmpty);
  let body: unknown;
  try {
    body =
      allowEmpty && bytes.length === 0
        ? {}
        : JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new AppError("INVALID_JSON");
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    const details = result.error.issues.flatMap((issue) => {
      if (issue.code === "unrecognized_keys") {
        return issue.keys.map((key) => ({
          path: [...issue.path, key].join("."),
          issue: "未知字段",
        }));
      }
      return [{ path: issue.path.join(".") || "body", issue: issue.message }];
    });
    throw new AppError("VALIDATION_ERROR", details);
  }
  return result.data;
}
