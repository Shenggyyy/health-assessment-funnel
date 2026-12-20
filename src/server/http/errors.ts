const errors = {
  INVALID_JSON: { status: 400, message: "请求体不是有效的 JSON" },
  INVALID_SESSION_ID: { status: 400, message: "sessionId 必须是有效的 UUID" },
  SESSION_NOT_FOUND: { status: 404, message: "测评会话不存在" },
  SESSION_COMPLETED: { status: 409, message: "测评已提交，无法修改答案" },
  ASSESSMENT_NOT_READY: { status: 409, message: "测评结果尚未生成" },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: "幂等键已用于其他会话" },
  PAYLOAD_TOO_LARGE: { status: 413, message: "请求体不能超过 16 KB" },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "请求体必须使用 application/json" },
  VALIDATION_ERROR: { status: 422, message: "请求字段校验失败" },
  INCOMPLETE_ANSWERS: { status: 422, message: "请先完成所有必答题" },
  INTERNAL_ERROR: { status: 500, message: "服务器内部错误" },
};

type ErrorCode = keyof typeof errors;
type ErrorDetail = { path: string; issue: string };

export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    readonly details?: ErrorDetail[],
  ) {
    super(errors[code].message);
    this.name = "AppError";
    this.status = errors[code].status;
  }
}

function errorResponse(cause: unknown): Response {
  if (cause instanceof AppError && cause.status < 500) {
    const { code, message, details, status } = cause;
    return Response.json({ error: { code, message, details } }, { status });
  }
  // 数据库异常和服务端响应校验失败都只记录到服务端日志。
  console.error("API request failed", cause);
  const { code, message, status } = new AppError("INTERNAL_ERROR");
  return Response.json({ error: { code, message } }, { status });
}

export function withErrorHandling<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    let response: Response;
    try {
      response = await handler(...args);
    } catch (cause) {
      response = errorResponse(cause);
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
}
