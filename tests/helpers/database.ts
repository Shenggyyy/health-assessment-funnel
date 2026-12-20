import { getDb } from "@/server/db";
import { requireTestDatabase } from "./test-url";

export async function clearTables() {
  // Keep the guard and TRUNCATE on the very same connection. Never truncate migration history.
  await getDb().$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    requireTestDatabase(row.name);
    await tx.$executeRaw`TRUNCATE TABLE payments, subscriptions, assessments, quiz_answers, quiz_sessions, users`;
  });
}
