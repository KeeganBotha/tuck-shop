// Tooling file: exempt from the process.env lint rule (SPEC version facts).
import { defineConfig, devices } from "@playwright/test";

// Mobile-first e2e (SPEC phase 7): the six viewports the storefront must pass
// at — 320 / 360 / 390 / 430 / 768 / 1280 — with no horizontal overflow.
// Every project runs the same specs against the dev server.
const widths = [320, 360, 390, 430, 768, 1280] as const;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env["CI"],
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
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
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env["CI"],
    timeout: 120_000,
  },
});
