import { getDb } from "@/server/db";

export async function pingDatabase() {
  await getDb().$queryRaw`SELECT 1`;
}
