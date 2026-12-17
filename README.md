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
| `npm test` | `test:db`, `test:app` and `test:concurrency` |
| `npm run test:db` | Applies all migrations to an in-process Postgres (PGlite) and tests the RPCs, RLS and grants |
| `npm run test:concurrency` | Starts a throwaway real PostgreSQL 17 (`embedded-postgres`, no Docker needed), applies all migrations and fires simultaneous requests: overselling, duplicate checkout, double transfer receipt, double refund approval, shift close during sales, chicken batches, duplicate form submissions |
| `npm run test:app` | App logic: POS and purchase totals checked against the database on random inputs, cart store, Jakarta dates, formatting, error messages, form schemas, P&L layout, safe login redirect, menu vs. page role checks |
| `npm run test:e2e` | After `npm run build`: starts `next start` and checks, without logging in, that every page redirects to login, forged cookies are refused, security headers are sent and the service-role key is in no browser file |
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

## Setting up a new Supabase project

1. Create the project, preferably in the Singapore region (closest to Jakarta).
2. SQL editor: run `docs/ALL_MIGRATIONS_COMBINED.sql` once (all migrations in order). This also
   creates the private storage bucket `attachments` for invoices and receipts.
3. Authentication → Sign In / Providers: turn **off** "Allow new users to sign up".
4. Authentication → URL Configuration: set the Site URL to the app's address (for example
   `https://pos.example.com`) and add it to the redirect URLs.
5. Project Settings → API: copy the URL, the anon key and the service-role key into
   `.env.local` (and later into Vercel).
6. Create the first owner: Authentication → Users → Add user, then in the SQL editor:

   ```sql
   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"owner"}' where email = 'owner@example.com';
   update profiles set role = 'owner', is_active = true, full_name = 'Nama Owner'
     where id = (select id from auth.users where email = 'owner@example.com');
   ```

   Sign in as that owner and create the outlets, then the other users, from the app.
7. Production only: do **not** run the demo seed. Demo data is for a separate demo project.

## Deployment (Vercel)

1. Import the repository in Vercel (framework preset: Next.js; build command `npm run build`).
2. Environment variables (Production and Preview), from `.env.example`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
   `NEXT_PUBLIC_RESTAURANT_NAME` (fallback only; the owner sets the name in Pengaturan Sistem).
   `SUPABASE_SERVICE_ROLE_KEY` is server-only: never prefix it with `NEXT_PUBLIC_`, and give
   Preview deployments a separate (demo) Supabase project rather than the production key.
3. `vercel.json` runs the server functions in `sin1` (Singapore). Change it if the Supabase
   project is in another region, so the app and the database stay close.
4. After the first deploy, put the production URL in Supabase → Authentication → URL
   Configuration (Site URL and redirect URLs).
5. Security headers (no framing, nosniff, referrer policy, HSTS) are set in `next.config.ts`.

### Go-live checklist

- [ ] All migrations applied; `npm run db:rehearse -- <last applied>` clean before each new one.
- [ ] Public sign-up disabled in Supabase Auth.
- [ ] Owner account created; demo accounts and demo data absent from the production project.
- [ ] Outlets, payment methods, service charge / tax and the cashier discount limit set in
      Pengaturan Sistem.
- [ ] Opening stock entered per location (stock opname), so sales have a cost (HPP).
- [ ] A test sale, receipt print (58 mm / 80 mm), refund approval and shift close done at each
      outlet, then voided.
- [ ] `npm test`, `npm run build` and `npm run test:e2e` pass on the release commit.
