// Tooling file: exempt from the process.env lint rule (SPEC version facts).
import "dotenv/config";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Unit + Postgres integration tests (SPEC dependencies). Financial invariants
// are never "done" on mocked tests, so the suite runs against a REAL database:
// TEST_DATABASE_URL, a separate database the tests may wipe. It is mapped onto
// DATABASE_URL here so src/lib/server/db.ts (via config.ts) connects to it
// without any test-mode branch in app code.
const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
if (!testDatabaseUrl) {
  throw new Error(
    "TEST_DATABASE_URL is not set — tests need their own Postgres database (see .env.example).",
  );
}
if (testDatabaseUrl === process.env["DATABASE_URL"] && process.env["CI"] !== "true") {
  throw new Error(
    "TEST_DATABASE_URL must differ from DATABASE_URL — the test suite truncates tables.",
  );
}
process.env["DATABASE_URL"] = testDatabaseUrl;
process.env["DIRECT_DATABASE_URL"] = testDatabaseUrl;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws when imported outside a React Server Component
      // graph; under vitest the whole server layer is the thing under test.
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["tests/e2e/**", "node_modules/**"],
    globalSetup: ["tests/global-setup.ts"],
    // One shared database: files run one at a time, tests within a file in order.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
