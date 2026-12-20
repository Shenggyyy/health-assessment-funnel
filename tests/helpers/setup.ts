import { afterAll, beforeAll } from "vitest";
import { testDatabaseUrl } from "./test-url";
import { getDb } from "@/server/db";
import { clearTables } from "./database";

const url = testDatabaseUrl();
process.env.DATABASE_URL = url;
process.env.DIRECT_URL = url;

beforeAll(clearTables);
afterAll(() => getDb().$disconnect());
