import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { testDatabaseUrl } from "./test-url";

export default function migrateTestDatabase() {
  const url = testDatabaseUrl();
  // Run the installed Prisma CLI through Node to avoid shell quoting and Windows .cmd files.
  const cli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [cli, "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
  });
}
