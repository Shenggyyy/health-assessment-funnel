import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "node prisma/seed.ts" },
  // generate 不需要连接数据库。迁移时必须提供 DIRECT_URL，不回退到事务池。
  datasource: { url: process.env.DIRECT_URL },
});
