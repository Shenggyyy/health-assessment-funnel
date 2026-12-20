import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";
import { pingDatabase } from "@/server/repositories/health.repository";

vi.mock("@/server/repositories/health.repository", () => ({ pingDatabase: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
});

it("returns 503 without leaking details when SELECT fails, and logs the cause", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const cause = new Error("private SQL details");
  vi.mocked(pingDatabase).mockRejectedValueOnce(cause);

  const response = await GET();

  expect(pingDatabase).toHaveBeenCalledTimes(1);
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const text = await response.text();
  expect(JSON.parse(text)).toStrictEqual({ status: "error", db: "error" });
  expect(text).not.toContain("private SQL details");
  expect(log).toHaveBeenCalledWith(expect.any(String), cause);
});
