// Prisma 7 CLI config (SPEC version facts). Tooling file: exempt from the
// process.env lint rule, which only covers src/.
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // Node 24 runs TypeScript natively; --env-file-if-exists keeps CI (no .env) working.
    seed: "node --env-file-if-exists=.env prisma/seed.mts",
  },
  datasource: {
    // Migrations need a direct (non-pooled) connection; the app itself
    // runs on DATABASE_URL, which in production is the pooled endpoint.
    // `||` not `??`: an empty DIRECT_DATABASE_URL= line (as in .env.example) must fall back.
    url: process.env["DIRECT_DATABASE_URL"] || process.env["DATABASE_URL"],
  },
});
