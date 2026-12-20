import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";
import { testDatabaseUrl } from "./tests/helpers/test-url";

const database = new URL(testDatabaseUrl());
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname) ||
  database.searchParams.has("host")
) {
  throw new Error("UI tests must use a local PostgreSQL test database");
}

const baseURL = "http://127.0.0.1:34168";

export default defineConfig({
  testDir: "./tests/ui",
  globalSetup: "./tests/helpers/migrate.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    ...devices["Pixel 7"],
    baseURL,
    locale: "zh-CN",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 34168",
    url: baseURL,
    // 不复用已有服务，避免误向开发库或线上库写入测试会话。
    reuseExistingServer: false,
    env: { DATABASE_URL: database.href, DIRECT_URL: database.href },
    timeout: 120_000,
  },
});
