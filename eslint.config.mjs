import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "src/generated/**",
    "coverage/**",
  ]),
  { rules: { "@typescript-eslint/no-explicit-any": "error" } },
  {
    files: ["src/server/domain/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["next", "@/server/db"],
          patterns: [
            { group: ["@prisma/*", "@/generated/*", "next/*", "@/server/repositories/*"] },
            { regex: "^(?:\\.\\./)+(?:server/)?(?:db(?:\\.[jt]s)?$|repositories/|generated/)" },
          ],
        },
      ],
    },
  },
]);
