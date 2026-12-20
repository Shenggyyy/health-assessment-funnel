import { expect, it, vi } from "vitest";
import { clearTables } from "../helpers/database";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
}));

vi.mock("@/server/db", () => ({
  getDb: () => ({
    $transaction: (run: (connection: typeof tx) => Promise<void>) => run(tx),
  }),
}));

it("blocks TRUNCATE if the actual database is not a test database", async () => {
  tx.$queryRaw.mockResolvedValueOnce([{ name: "health_dev" }]);
  await expect(clearTables()).rejects.toThrow(/_test/);
  expect(tx.$queryRaw).toHaveBeenCalledOnce();
  expect(tx.$executeRaw).not.toHaveBeenCalled();
});
