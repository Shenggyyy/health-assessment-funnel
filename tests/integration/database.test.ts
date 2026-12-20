import { expect, it } from "vitest";
import { getDb } from "@/server/db";
import { clearTables } from "../helpers/database";

it("uses one Prisma client in the test database and clears application data", async () => {
  const db = getDb();
  expect(getDb()).toBe(db);
  const [row] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  expect(row.name).toMatch(/_test$/);
  expect(await db.user.count()).toBe(0);

  await db.quizSession.create({ data: { user: { create: {} } } });
  expect(await db.user.count()).toBe(1);
  await clearTables();
  expect(await db.user.count()).toBe(0);
  expect(await db.quizSession.count()).toBe(0);
});
