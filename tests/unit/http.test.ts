import { afterEach, expect, it, vi } from "vitest";
import { AppError, withErrorHandling } from "@/server/http/errors";
import { parseJsonBody } from "@/server/http/request";
import { createSessionSchema } from "@/shared/schemas/session";

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([
  new Error("private SQL: SELECT * FROM quiz_sessions"),
  new AppError("INTERNAL_ERROR", [{ path: "db", issue: "private diagnostics" }]),
])("logs the original cause and keeps 500 responses generic (%#)", async (cause) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const handler = withErrorHandling(async () => {
    throw cause;
  });
  const response = await handler();
  expect(response.status).toBe(500);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toStrictEqual({
    error: { code: "INTERNAL_ERROR", message: "服务器内部错误" },
  });
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.any(String), cause);
});

it("rejects invalid UTF-8 before a replacement character can turn it into valid JSON", async () => {
  const request = new Request("http://localhost/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: new Uint8Array([0x22, 0xff, 0x22]),
  });
  await expect(parseJsonBody(request, createSessionSchema)).rejects.toMatchObject({
    code: "INVALID_JSON",
    status: 400,
  });
});
