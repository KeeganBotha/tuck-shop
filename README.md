# Tuckshop

A private, invite-only office tuckshop: colleagues scan the fridge QR, record
what they took against a prepaid balance or an approved tab, and the owner
records stock, verifies payments and reads real financial statements. Real
accrual double-entry bookkeeping sits underneath every event. App #4 of the
personal suite — it mirrors the
[Journal](https://github.com/KeeganBotha/journal) repo's structure and
conventions, plus a test suite that runs against a real Postgres.

## Stack

Next.js (App Router) · TypeScript · Tailwind + shadcn/ui · Postgres + Prisma ·
Better Auth (Google OAuth) · Zod · react-hook-form · Vitest · Playwright

## Getting started

1. **Env vars** — copy `.env.example` to `.env` and fill it in:
   - `DATABASE_URL` — a Postgres connection string (local Postgres or a free
     [Prisma Postgres](https://console.prisma.io) database)
   - `DIRECT_DATABASE_URL` — optional non-pooled URL for migrations
     (falls back to `DATABASE_URL`)
   - `TEST_DATABASE_URL` — a **separate** database for the test suite; the
     tests migrate it and truncate tables between runs (`docker compose up`
     provides one on port 5433, or create one on a local server)
   - `BETTER_AUTH_SECRET` — `openssl rand -base64 32`
   - `BETTER_AUTH_URL` — `http://localhost:3000` in development
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — an OAuth client from
     [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
     with `http://localhost:3000/api/auth/callback/google` as an authorized
     redirect URI
   - `OWNER_EMAIL` — the admin's Google email; bootstrapped as ADMIN
   - `APP_TIMEZONE` — an IANA name such as `Africa/Johannesburg`; every
     "today" and effective date is computed in it
2. `npm install`
3. `npm run db:migrate` — applies migrations and generates the Prisma client
4. `npm run dev`

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | dev server |
| `npm run check` | route typegen + eslint + tsc (CI runs this on every push/PR) |
| `npm test` | Vitest unit + Postgres integration tests against `TEST_DATABASE_URL` (CI too) |
| `npm run test:e2e` | Playwright, six viewports from 320px to 1280px, against the dev server (`npx playwright install chromium` once) |
| `npm run build` | prisma generate → migrate deploy → next build (what Vercel runs) |
| `npm run db:migrate` | create/apply migrations in development |
| `npm run db:studio` | browse the database |

## Structure

Every feature follows action → service → provider; providers are the only
files that touch the database, and every query is scoped to the session
(the customer's own account, or an asserted ADMIN role). Feature folders live
under `src/app/(app)/<feature>/` with `_data/` (schemas, service, provider)
and `_components/`; shared components live in `src/components/`. ESLint
enforces the boundaries: `process.env` is only readable in
`src/lib/server/config.ts`, and the Prisma client is only importable from
providers (and from test files, for setup and assertions).

Money is integer cents everywhere. Journal entries, lines, stock movements and
sales are immutable at the database level: corrections are always new rows.
Custom SQL (checks, triggers) lives in migration files that Prisma does not
model — never "fix" drift by deleting them.

The full conventions (architecture, security, UI) and the app spec live in
project docs kept outside the repo.

## Deployment

Pushing `main` deploys via Vercel's Git integration: the build regenerates the
Prisma client and applies pending migrations against the production database.
After a schema change, restart your local dev server — a running server keeps
the previously generated Prisma client in memory.
