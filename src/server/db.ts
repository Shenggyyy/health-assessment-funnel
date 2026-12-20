import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5000 });
  return new PrismaClient({ adapter });
}

// Next.js reloads modules in development. Only that environment needs a process-wide cache.
const cache: { prisma?: PrismaClient } =
  process.env.NODE_ENV === "development"
    ? (globalThis as typeof globalThis & { prisma?: PrismaClient })
    : {};

export function getDb() {
  return (cache.prisma ??= createClient());
}
