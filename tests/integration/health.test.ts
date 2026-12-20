import { expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

it("checks the live database on GET /api/health", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toStrictEqual({ status: "ok", db: "ok" });
});
