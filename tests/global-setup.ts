// Runs once before the vitest suite: bring the TEST database to the current
// migration state. Tooling file — it may read process.env (outside src/).
import { execFileSync } from "node:child_process";

export default function globalSetup() {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url },
  });
}
