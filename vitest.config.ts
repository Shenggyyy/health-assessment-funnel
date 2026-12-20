import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "database",
          include: ["tests/{integration,e2e}/**/*.test.ts"],
          fileParallelism: false,
          globalSetup: ["./tests/helpers/migrate.ts"],
          setupFiles: ["./tests/helpers/setup.ts"],
        },
      },
    ],
  },
});
