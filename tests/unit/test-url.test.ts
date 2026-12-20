import { afterEach, expect, it, vi } from "vitest";
import { requireTestDatabase, testDatabaseUrl } from "../helpers/test-url";

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each(["health_dev", "postgres", "health_test_backup", "test", ""])(
  "refuses to clear %s",
  (name) => {
    expect(() => requireTestDatabase(name)).toThrow(/_test/);
  },
);

it("never falls back to the app URL when TEST_DATABASE_URL is missing", () => {
  vi.stubEnv("TEST_DATABASE_URL", undefined);
  expect(testDatabaseUrl).toThrow(/TEST_DATABASE_URL/);
});

it.each(["health_dev", "health_test?database=health_dev", "health_test%20"])(
  "rejects an unsafe migration target %s",
  (path) => {
    vi.stubEnv("TEST_DATABASE_URL", "postgresql://localhost:5433/" + path);
    expect(testDatabaseUrl).toThrow();
  },
);
