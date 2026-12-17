# Ayam Penyet POS & Inventory

Multi-outlet POS, inventory, purchasing and reporting for an Indonesian Ayam Penyet restaurant.
Next.js (App Router) + Supabase (Postgres, Auth, RLS). The UI is in Bahasa Indonesia (IDR,
`id-ID`, Asia/Jakarta).

- Requirements: `docs/SPEC.md`
- Architecture, business decisions and module status: `docs/IMPLEMENTATION_PLAN.md`

## Local development

```bash
npm install
cp .env.example .env.local   # fill in the Supabase URL and keys
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build (includes type checking) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | All database tests (`test:db` then `test:concurrency`) |
| `npm run test:db` | Applies all migrations to an in-process Postgres (PGlite) and tests the RPCs, RLS and grants |
| `npm run test:concurrency` | Starts a throwaway real PostgreSQL 17 (`embedded-postgres`, no Docker needed), applies all migrations and fires simultaneous requests: overselling, duplicate checkout, double transfer receipt, double refund approval, shift close during sales, chicken batches, duplicate form submissions |
| `npm run db:rehearse -- <n>` | Copies the live data (read-only) into an in-memory Postgres at migration `n`, applies the newer migrations and runs sanity checks |

## Database

Migrations live in `supabase/migrations/` and are applied **in order** in the Supabase SQL
editor. For a new project you can paste `docs/ALL_MIGRATIONS_COMBINED.sql` in one go.

Demo data (2 outlets + central warehouse, users, products, purchases, transfers, sales):

```bash
node --env-file=.env.local supabase/seed/run-seed.mjs
```

Demo logins (demo data only, never in production): `admin@ayampenyet.demo` / `DemoAdmin123!`,
`kasir1@ayampenyet.demo` / `DemoKasir123!`. The seed script lists the rest.

User roles come from `app_metadata.role`, which only the server (service role) can set.
Create users from **Pengaturan → Pengguna**. Accounts registered any other way start as
inactive cashiers. Also turn off "Allow new users to sign up" in Supabase → Authentication →
Sign In / Providers, since the app never uses public sign-up.

### Rehearsing migrations on live data

`npm run db:rehearse -- <last applied migration number>` copies the live data (read-only, via
the service role) into an in-memory Postgres, applies the pending migrations and runs sanity
checks, so a migration that would fail on real data is caught before it reaches Supabase.

## Deployment (Vercel)

Set the variables from `.env.example` in the Vercel project. `SUPABASE_SERVICE_ROLE_KEY` is
server-only: never prefix it with `NEXT_PUBLIC_`.
