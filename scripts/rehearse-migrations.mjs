// Rehearses pending migrations against a copy of the live data, without
// touching the live database: reads every table through the service role
// (GET only), loads the rows into an in-memory Postgres (PGlite) built up to
// the last applied migration, applies the remaining migrations, then runs
// sanity checks. Nothing is written to Supabase.
//
// Usage: npm run db:rehearse -- <last applied migration number>, e.g. 20
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { PGlite } from "@electric-sql/pglite"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const applied = Number(process.argv[2])
if (!Number.isInteger(applied) || applied < 1) {
  console.error("Usage: npm run db:rehearse -- <last applied migration number>")
  process.exit(1)
}

const env = Object.fromEntries(
  fs
    .readFileSync(path.join(root, ".env.local"), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=")
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]
    })
)
const url = env.NEXT_PUBLIC_SUPABASE_URL
const key = env.SUPABASE_SERVICE_ROLE_KEY
const headers = { apikey: key, Authorization: `Bearer ${key}` }

const db = new PGlite()
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text,
    raw_user_meta_data jsonb not null default '{}', raw_app_meta_data jsonb not null default '{}',
    last_sign_in_at timestamptz, created_at timestamptz not null default now());
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
`)

const dir = path.join(root, "supabase/migrations")
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()
const load = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/create extension[^;]*;/gi, "")
for (const f of files.filter((f) => Number(f.slice(0, 4)) <= applied)) await db.exec(load(f))
console.log(`schema at ${String(applied).padStart(4, "0")}`)

// auth users
const users = await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers }).then((r) => r.json())
for (const u of users.users ?? []) {
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, last_sign_in_at, created_at)
     values ($1,$2,$3,$4,$5,$6)`,
    [u.id, u.email, u.user_metadata ?? {}, u.app_metadata ?? {}, u.last_sign_in_at, u.created_at]
  )
}

const { rows: tables } = await db.query(
  `select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`
)
await db.exec(`truncate ${tables.map((t) => `public.${t.table_name}`).join(", ")} cascade`)
await db.exec(`set session_replication_role = replica`) // no triggers / FK checks while copying
let total = 0
for (const { table_name: t } of tables) {
  const { rows: cols } = await db.query(
    `select column_name, data_type from information_schema.columns
     where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' and generation_expression is null
     order by ordinal_position`,
    [t]
  )
  const names = cols.map((c) => c.column_name)
  const isJson = new Set(cols.filter((c) => c.data_type === 'json' || c.data_type === 'jsonb').map((c) => c.column_name))
  let offset = 0
  for (;;) {
    const res = await fetch(`${url}/rest/v1/${t}?select=${names.join(",")}&limit=1000&offset=${offset}`, { headers })
    if (!res.ok) {
      console.log(`  ! ${t}: ${res.status} ${(await res.text()).slice(0, 100)}`)
      break
    }
    const rows = await res.json()
    for (const r of rows) {
      const vals = names.map((n) =>
        r[n] === null
          ? null
          : isJson.has(n)
            ? JSON.stringify(r[n])
            : Array.isArray(r[n])
              ? `{${r[n].map((x) => `"${String(x).replace(/["\\]/g, "\\$&")}"`).join(",")}}`
              : r[n]
      )
      await db.query(
        `insert into public.${t} (${names.map((n) => `"${n}"`).join(",")}) values (${names.map((_, i) => `$${i + 1}`).join(",")})`,
        vals
      )
    }
    total += rows.length
    if (rows.length < 1000) break
    offset += 1000
  }
}
await db.exec(`set session_replication_role = origin`)
console.log(`copied ${total} rows from ${tables.length} tables, ${users.users?.length ?? 0} auth users`)

for (const f of files.filter((f) => Number(f.slice(0, 4)) > applied)) {
  try {
    await db.exec(load(f))
    console.log(`  ok   ${f}`)
  } catch (e) {
    console.log(`  FAIL ${f}: ${e.message}`)
    process.exit(1)
  }
}

// Sanity checks on the migrated copy.
const q = async (label, sql, params = []) => {
  try {
    const { rows } = await db.query(sql, params)
    console.log(label, JSON.stringify(rows[0] ?? rows).slice(0, 600))
  } catch (e) {
    console.log(label, "ERROR", e.message)
  }
}
const { rows: owners } = await db.query(`select id from profiles where role = 'owner' and is_active limit 1`)
if (owners[0]) await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [owners[0].id])
await q(
  "stock with zero average cost:",
  `select count(*) as n, coalesce(string_agg(ii.name || ' @ ' || l.name || ' ×' || b.quantity_on_hand::float8, '; '), '') as lines
   from inventory_balances b join inventory_items ii on ii.id = b.inventory_item_id join inventory_locations l on l.id = b.location_id
   where b.quantity_on_hand > 0 and b.average_unit_cost = 0`
)
await q("negative balances:", `select count(*) from inventory_balances where quantity_on_hand < 0`)
await q("purchases paid w/o payments:", `select count(*) from purchases p where payment_status = 'paid'
  and not exists (select 1 from purchase_payments pp where pp.purchase_id = p.id)`)
await q("purchase status vs payments mismatch:", `select count(*) from purchases p
  where payment_status::text <> case when coalesce((select sum(amount) from purchase_payments where purchase_id = p.id),0) >= total_cost then 'paid'
    when coalesce((select sum(amount) from purchase_payments where purchase_id = p.id),0) > 0 then 'partial' else 'unpaid' end`)
await q("inactive profiles:", `select count(*) filter (where not is_active) as inactive, count(*) as total from profiles`)
await q("financial_report (all time):", `select financial_report('2024-01-01', (now() at time zone 'Asia/Jakarta')::date, null) as r`)
await q("purchase_report:", `select purchase_report('2024-01-01', (now() at time zone 'Asia/Jakarta')::date, null)->'totals' as r`)
await q("dashboard_snapshot:", `select jsonb_object_keys(dashboard_snapshot(null)) as k`)
await q("valuation rows:", `select jsonb_array_length(inventory_valuation_report(null)) as n`)
await q("unconvertible recipe lines:", `select _unconvertible_recipe_item() as item`)
await q("list_users:", `select jsonb_array_length(list_users()) as n`)

// What each active user's bell would show (role only, no names).
const hasNotifications = (await db.query(`select to_regprocedure('my_notifications()') as f`)).rows[0].f
if (hasNotifications) {
  const { rows: people } = await db.query(`select id, role from profiles where is_active order by role`)
  for (const [i, person] of people.entries()) {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [person.id])
    await q(
      `notifications ${person.role} #${i + 1}:`,
      `select coalesce(string_agg(n->>'kind' || '=' || (n->>'count'), ', '), '(none)') as items
       from jsonb_array_elements(my_notifications()->'items') n`
    )
  }
}
await db.close()
