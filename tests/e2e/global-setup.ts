// Runs once before the browser tests: migrate the TEST database, then wipe
// and seed it. Tooling file: may read process.env.
import { execFileSync } from "node:child_process";

export default function globalSetup() {
  const url = process.env["TEST_DATABASE_URL"];
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const env = { ...process.env, DATABASE_URL: process.env["DATABASE_URL"] ?? "", DIRECT_DATABASE_URL: url };
  execFileSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", env: { ...env, DATABASE_URL: url } });
  execFileSync("node", ["tests/e2e/seed.mts"], { stdio: "inherit", env });
}
