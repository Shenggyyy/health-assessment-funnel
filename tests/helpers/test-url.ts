export function requireTestDatabase(name: string) {
  if (!name.endsWith("_test")) {
    throw new Error("Refusing database operation: database name must end in _test");
  }
}

export function testDatabaseUrl() {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) throw new Error("TEST_DATABASE_URL is required");
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.searchParams.has("database")) {
    throw new Error("Invalid TEST_DATABASE_URL");
  }
  requireTestDatabase(decodeURIComponent(url.pathname.slice(1)));
  return value;
}
