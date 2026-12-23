// Tooling file: exempt from the process.env lint rule (SPEC version facts).
import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";
import { E2E_ORIGIN, E2E_PORT } from "./tests/e2e/fixtures";

// Mobile-first e2e (SPEC phase 7): the six viewports the storefront must pass
// at — 320 / 360 / 390 / 430 / 768 / 1280 — with no horizontal overflow.
// Every project runs the same specs against a dev server of its own, on its
// own port and on the TEST database, which the run wipes and seeds first
// (tests/e2e/global-setup.ts). Your development data is never touched.
const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set: the browser tests need their own database.");
const widths = [320, 360, 390, 430, 768, 1280] as const;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One shared database: one test at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? "github" : "list",
  use: {
    baseURL: E2E_ORIGIN,
    trace: "retain-on-failure",
    // A missing control fails in seconds, not at the test timeout.
    actionTimeout: 10_000,
  },
  projects: widths.map((width) => ({
    name: `w${width}`,
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width, height: width < 768 ? 740 : 900 },
      isMobile: width < 768,
      hasTouch: width < 768,
    },
  })),
  webServer: {
    command: `npx next dev -p ${E2E_PORT}`,
    url: `${E2E_ORIGIN}/sign-in`,
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
    env: { DATABASE_URL: testDatabaseUrl, DIRECT_DATABASE_URL: testDatabaseUrl, BETTER_AUTH_URL: E2E_ORIGIN },
  },
});
