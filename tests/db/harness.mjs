// In-process Postgres (PGlite) harness for database-level tests.
// Applies every migration in supabase/migrations against a fresh database,
// with a minimal stand-in for Supabase's auth schema and API roles, then
// seeds a small deterministic fixture.
//
// Note: PGlite runs as superuser, so RLS is only enforced after
// `asRole(...)` switches to the `authenticated` role.

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { PGlite } from "@electric-sql/pglite"

const here = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.resolve(here, "../../supabase/migrations")

export const ids = {
  owner: "00000000-0000-0000-0000-0000000000a1",
  admin: "00000000-0000-0000-0000-0000000000a2",
  cashier1: "00000000-0000-0000-0000-0000000000a3",
  cashier2: "00000000-0000-0000-0000-0000000000a4",
  outlet1: "00000000-0000-0000-0000-0000000000b1",
  outlet2: "00000000-0000-0000-0000-0000000000b2",
  warehouseOutlet: "00000000-0000-0000-0000-0000000000b3",
  loc1: "00000000-0000-0000-0000-0000000000c1",
  loc2: "00000000-0000-0000-0000-0000000000c2",
  locWh: "00000000-0000-0000-0000-0000000000c3",
  unitPcs: "00000000-0000-0000-0000-0000000000d1",
  unitGram: "00000000-0000-0000-0000-0000000000d2",
  unitKg: "00000000-0000-0000-0000-0000000000d3",
  dada: "00000000-0000-0000-0000-0000000000e1",
  paha: "00000000-0000-0000-0000-0000000000e2",
  beras: "00000000-0000-0000-0000-0000000000e3",
  kemasan: "00000000-0000-0000-0000-0000000000e4",
  paketDada: "00000000-0000-0000-0000-0000000000f1",
  ayamSatuan: "00000000-0000-0000-0000-0000000000f2",
  variantDada: "00000000-0000-0000-0000-0000000000f3",
  variantPaha: "00000000-0000-0000-0000-0000000000f4",
  supplier: "00000000-0000-0000-0000-000000000101",
  wholeChicken: "00000000-0000-0000-0000-0000000000e5",
}

// Stand-in for Supabase's auth schema and API roles.
export const bootstrapSql = `
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (
    id uuid primary key, email text,
    raw_user_meta_data jsonb not null default '{}',
    raw_app_meta_data jsonb not null default '{}',
    last_sign_in_at timestamptz,
    created_at timestamptz not null default now()
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
`

// Applies every migration in order. `db.exec(sql)` must run a multi-statement
// script (PGlite's exec, or pg's simple-query `query`).
export async function applyMigrations(db, { stripExtensions = true } = {}) {
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
  for (const file of files) {
    let sql = fs.readFileSync(path.join(migrationsDir, file), "utf8")
    // PGlite ships without pgcrypto/btree_gist; gen_random_uuid() is core.
    if (stripExtensions) sql = sql.replace(/create extension[^;]*;/gi, "")
    try {
      await db.exec(sql)
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${error.message}`)
    }
  }
}

export async function createDb({ seed = true } = {}) {
  const db = new PGlite()
  await db.exec(bootstrapSql)
  await applyMigrations(db)
  if (seed) await seedFixture(db)
  return db
}

// `db` needs exec(sql) and query(sql, params) -> { rows }.
export async function seedFixture(db) {
  const users = [
    [ids.owner, "owner@test", "Owner", "owner"],
    [ids.admin, "admin@test", "Admin", "admin"],
    [ids.cashier1, "kasir1@test", "Kasir 1", "cashier"],
    [ids.cashier2, "kasir2@test", "Kasir 2", "cashier"],
  ]
  for (const [id, email, name, role] of users) {
    await db.query(
      `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3, $4)`,
      [id, email, { full_name: name }, { role }]
    )
  }

  await db.exec(`
    insert into outlets (id, code, name, is_central_warehouse) values
      ('${ids.outlet1}', 'OUT1', 'Outlet 1', false),
      ('${ids.outlet2}', 'OUT2', 'Outlet 2', false),
      ('${ids.warehouseOutlet}', 'WH1', 'Gudang Pusat', true);

    insert into inventory_locations (id, outlet_id, type, name) values
      ('${ids.loc1}', '${ids.outlet1}', 'outlet', 'Lokasi Outlet 1'),
      ('${ids.loc2}', '${ids.outlet2}', 'outlet', 'Lokasi Outlet 2'),
      ('${ids.locWh}', '${ids.warehouseOutlet}', 'warehouse', 'Gudang');

    -- Admin is assigned to outlet 1 only; cashiers to one outlet each.
    insert into user_outlets (user_id, outlet_id) values
      ('${ids.admin}', '${ids.outlet1}'),
      ('${ids.cashier1}', '${ids.outlet1}'),
      ('${ids.cashier2}', '${ids.outlet2}');

    insert into suppliers (id, name) values ('${ids.supplier}', 'Toko Sembako');

    insert into units (id, code, name, is_base_unit) values
      ('${ids.unitPcs}', 'pcs', 'Pcs', true),
      ('${ids.unitGram}', 'g', 'Gram', true),
      ('${ids.unitKg}', 'kg', 'Kilogram', false);
    insert into unit_conversions (from_unit_id, to_unit_id, factor) values ('${ids.unitKg}', '${ids.unitGram}', 1000);

    insert into inventory_items (id, sku, name, type, base_unit_id) values
      ('${ids.dada}', 'DADA', 'Dada Ayam', 'chicken_part', '${ids.unitPcs}'),
      ('${ids.paha}', 'PAHA', 'Paha Atas', 'chicken_part', '${ids.unitPcs}'),
      ('${ids.beras}', 'BERAS', 'Beras', 'raw_ingredient', '${ids.unitGram}'),
      ('${ids.kemasan}', 'BOX', 'Kemasan', 'packaging', '${ids.unitPcs}'),
      ('${ids.wholeChicken}', 'AYM-UTUH', 'Ayam Utuh', 'whole_chicken', '${ids.unitPcs}');

    -- Paket Dada: 1 dada + 0.1 kg beras (recipe in kg, stock in gram) +
    -- 1 kemasan for takeaway/delivery only.
    insert into products (id, sku, name, selling_price) values
      ('${ids.paketDada}', 'PKT-DADA', 'Paket Ayam Penyet Dada', 22000),
      ('${ids.ayamSatuan}', 'AYM', 'Ayam Goreng Satuan', 12000);

    insert into product_outlet_prices (product_id, outlet_id, selling_price) values
      ('${ids.paketDada}', '${ids.outlet2}', 25000);

    insert into product_variants (id, product_id, name, price_delta) values
      ('${ids.variantDada}', '${ids.ayamSatuan}', 'Dada', 1000),
      ('${ids.variantPaha}', '${ids.ayamSatuan}', 'Paha Atas', 0);
  `)

  const recipe = async (productId, variantId, items) => {
    const { rows } = await db.query(
      `insert into product_recipes (product_id, variant_id) values ($1, $2) returning id`,
      [productId, variantId]
    )
    for (const [itemId, qty, unitId, orderTypes] of items) {
      await db.query(
        `insert into product_recipe_items (recipe_id, inventory_item_id, quantity, unit_id, applies_to_order_types)
         values ($1, $2, $3, $4, coalesce($5::order_type[], array['dine_in','takeaway','delivery']::order_type[]))`,
        [rows[0].id, itemId, qty, unitId, orderTypes ?? null]
      )
    }
  }

  await recipe(ids.paketDada, null, [
    [ids.dada, 1, ids.unitPcs],
    [ids.beras, 0.1, ids.unitKg],
    [ids.kemasan, 1, ids.unitPcs, "{takeaway,delivery}"],
  ])
  await recipe(ids.ayamSatuan, ids.variantDada, [[ids.dada, 1, ids.unitPcs]])
  await recipe(ids.ayamSatuan, ids.variantPaha, [[ids.paha, 1, ids.unitPcs]])
}

// Opening balance through the ledger function (as superuser, no RLS).
export async function openingBalance(db, itemId, locationId, quantity, unitCost) {
  await db.query(
    `select record_inventory_movement($1, $2, 'opening_balance', $3, $4, 'test', null, $5, 'Saldo awal')`,
    [itemId, locationId, quantity, unitCost, ids.owner]
  )
}

// Runs fn as an API user: sets the JWT subject and switches to the
// `authenticated` role so RLS and column grants apply, then restores.
export async function asUser(db, userId, fn) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId])
  await db.exec(`set role authenticated`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role`)
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`)
  }
}

export async function rpc(db, userId, sql, params = []) {
  return asUser(db, userId, async () => (await db.query(sql, params)).rows[0])
}

export async function balance(db, itemId, locationId) {
  const { rows } = await db.query(
    `select quantity_on_hand::float8 as qty, average_unit_cost::float8 as cost
     from inventory_balances where inventory_item_id = $1 and location_id = $2`,
    [itemId, locationId]
  )
  return rows[0] ?? { qty: 0, cost: 0 }
}

// Opens a cashier shift as the given user (checkout requires one).
export async function openShift(db, userId, outletId, openingCash = 0) {
  const { r } = await rpc(db, userId, `select open_cashier_shift($1, $2) as r`, [outletId, openingCash])
  return r.shift_id
}
