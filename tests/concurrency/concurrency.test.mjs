// Concurrency tests against a real PostgreSQL server (embedded-postgres),
// with many simultaneous connections. PGlite (tests/db) is single-connection,
// so races between cashiers, duplicate submissions and double approvals can
// only be exercised here.
//
// Every call runs like a PostgREST request: its own connection, one
// transaction, role `authenticated`, JWT subject set for that transaction.
//
// Run: npm run test:concurrency

import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import fs from "node:fs"
import net from "node:net"
import os from "node:os"
import path from "node:path"

import EmbeddedPostgres from "embedded-postgres"
import pg from "pg"

import { applyMigrations, bootstrapSql, ids, seedFixture } from "../db/harness.mjs"

let server
let pool
let dataDir

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.unref()
    s.on("error", reject)
    s.listen(0, () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

// Superuser access (fixture setup and assertions; bypasses RLS).
const sql = async (text, params = []) => (await pool.query(text, params)).rows
const one = async (text, params = []) => (await sql(text, params))[0]

// One API request as `userId`. Resolves to { ok, value } or { ok: false, error }.
async function call(userId, text, params = []) {
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query("set local role authenticated")
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId])
    const { rows } = await client.query(text, params)
    await client.query("commit")
    return { ok: true, value: rows[0]?.r }
  } catch (error) {
    await client.query("rollback").catch(() => {})
    return { ok: false, error }
  } finally {
    client.release()
  }
}

async function mustCall(userId, text, params = []) {
  const res = await call(userId, text, params)
  if (!res.ok) throw res.error
  return res.value
}

// Fires all calls at once; each gets its own connection.
const race = (calls) => Promise.all(calls.map((fn) => fn()))

const oks = (results) => results.filter((r) => r.ok)
const fails = (results) => results.filter((r) => !r.ok)
const deadlocks = (results) => fails(results).filter((r) => r.error.code === "40P01")

async function qty(itemId, locationId) {
  const row = await one(
    `select quantity_on_hand::float8 as q from inventory_balances where inventory_item_id = $1 and location_id = $2`,
    [itemId, locationId]
  )
  return row?.q ?? 0
}

// The balance must equal the sum of its movements (perpetual ledger).
async function assertLedgerConsistent(itemId, locationId) {
  const row = await one(
    `select coalesce(sum(quantity), 0)::float8 as moved from inventory_movements
     where inventory_item_id = $1 and location_id = $2`,
    [itemId, locationId]
  )
  assert.equal(await qty(itemId, locationId), row.moved, "balance equals the sum of movements")
}

async function setStock(itemId, locationId, target, unitCost) {
  const delta = target - (await qty(itemId, locationId))
  if (delta !== 0) {
    await sql(
      `select record_inventory_movement($1, $2, 'stock_adjustment', $3, $4, 'test', null, $5, 'Setup uji')`,
      [itemId, locationId, delta, unitCost, ids.owner]
    )
  }
}

function sale(outletId, overrides = {}) {
  const price = outletId === ids.outlet2 ? 25000 : 22000
  return {
    outlet_id: outletId,
    order_type: "dine_in",
    idempotency_key: randomUUID(),
    discount: 0,
    items: [{ product_id: ids.paketDada, quantity: 1 }],
    payments: [{ payment_method: "cash", amount: price }],
    cash_received: price,
    ...overrides,
  }
}

const checkout = (userId, body) => () => call(userId, `select checkout_sale($1) as r`, [body])

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ayam-pg-"))
  const port = await freePort()
  server = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    onLog: () => {},
    onError: () => {},
  })
  await server.initialise()
  await server.start()
  await server.createDatabase("ayam")

  pool = new pg.Pool({ host: "127.0.0.1", port, user: "postgres", password: "postgres", database: "ayam", max: 40 })
  // Stopping the server at teardown terminates connections that are still
  // closing; without a listener that error would fail the run.
  pool.on("connect", (client) => client.on("error", () => {}))
  pool.on("error", () => {})

  const db = { exec: (text) => pool.query(text), query: (text, params) => pool.query(text, params) }
  await db.exec(bootstrapSql)
  await applyMigrations(db, { stripExtensions: false })
  await seedFixture(db)

  // Every seller needs an open shift at outlet 1 (owner/admin can sell too).
  for (const user of [ids.cashier1, ids.admin, ids.owner]) {
    await mustCall(user, `select open_cashier_shift($1, 0) as r`, [ids.outlet1])
  }
  await mustCall(ids.cashier2, `select open_cashier_shift($1, 0) as r`, [ids.outlet2])

  await setStock(ids.beras, ids.loc1, 100000, 12)
  await setStock(ids.beras, ids.loc2, 100000, 12)
})

after(async () => {
  await pool?.end()
  await server?.stop()
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true })
})

describe("concurrent checkout", () => {
  test("20 simultaneous sales against 5 in stock: exactly 5 succeed, no negative stock", async () => {
    await setStock(ids.dada, ids.loc1, 5, 2000)
    const sellers = [ids.cashier1, ids.admin, ids.owner]
    const results = await race(Array.from({ length: 20 }, (_, i) => checkout(sellers[i % 3], sale(ids.outlet1))))

    assert.deepEqual(deadlocks(results), [], "no deadlocks")
    assert.equal(oks(results).length, 5, "exactly the available stock is sold")
    for (const f of fails(results)) assert.match(f.error.message, /stok|Stok/, f.error.message)

    assert.equal(await qty(ids.dada, ids.loc1), 0)
    await assertLedgerConsistent(ids.dada, ids.loc1)
    await assertLedgerConsistent(ids.beras, ids.loc1)

    const invoices = oks(results).map((r) => r.value.invoice_number)
    assert.equal(new Set(invoices).size, invoices.length, "invoice numbers are unique")
  })

  test("two outlets selling the same item do not block or affect each other", async () => {
    await setStock(ids.dada, ids.loc1, 10, 2000)
    await setStock(ids.dada, ids.loc2, 10, 2000)
    const results = await race([
      ...Array.from({ length: 10 }, () => checkout(ids.cashier1, sale(ids.outlet1))),
      ...Array.from({ length: 10 }, () => checkout(ids.cashier2, sale(ids.outlet2))),
    ])
    assert.equal(oks(results).length, 20, fails(results).map((f) => f.error.message).join("; "))
    assert.equal(await qty(ids.dada, ids.loc1), 0)
    assert.equal(await qty(ids.dada, ids.loc2), 0)
  })

  test("the same submission sent 10 times at once creates one sale", async () => {
    await setStock(ids.dada, ids.loc1, 10, 2000)
    const body = sale(ids.outlet1)
    const results = await race(Array.from({ length: 10 }, () => checkout(ids.cashier1, body)))

    const { n } = await one(`select count(*)::int as n from sales where idempotency_key = $1`, [body.idempotency_key])
    assert.equal(n, 1, "one sale for one idempotency key")
    assert.equal(await qty(ids.dada, ids.loc1), 9, "stock deducted once")
    assert.equal(oks(results).length, 10, fails(results).map((f) => f.error.message).join("; "))
    assert.equal(new Set(oks(results).map((r) => r.value.sale_id)).size, 1, "every retry returns the same sale")
  })

  test("mixed basket sales lock items in a consistent order (no deadlocks)", async () => {
    await setStock(ids.dada, ids.loc1, 50, 2000)
    await setStock(ids.paha, ids.loc1, 50, 2500)
    const basket = (order) =>
      sale(ids.outlet1, {
        items: order.map((variant) => ({ product_id: ids.ayamSatuan, variant_id: variant, quantity: 1 })),
        payments: [{ payment_method: "cash", amount: 25000 }],
        cash_received: 25000,
      })
    const results = await race(
      Array.from({ length: 30 }, (_, i) =>
        checkout(i % 2 ? ids.cashier1 : ids.admin, basket(i % 2 ? [ids.variantDada, ids.variantPaha] : [ids.variantPaha, ids.variantDada]))
      )
    )
    assert.deepEqual(deadlocks(results).map((r) => r.error.message), [])
    assert.equal(oks(results).length, 30, fails(results).map((f) => f.error.message).join("; "))
    assert.equal(await qty(ids.dada, ids.loc1), 20)
    assert.equal(await qty(ids.paha, ids.loc1), 20)
  })

  test("stock written off as waste while selling never goes negative", async () => {
    await setStock(ids.dada, ids.loc1, 6, 2000)
    const waste = () =>
      call(ids.admin, `select record_inventory_waste($1) as r`, [
        { idempotency_key: randomUUID(), location_id: ids.loc1, inventory_item_id: ids.dada, quantity: 1, reason: "ayam_rusak" },
      ])
    const results = await race([
      ...Array.from({ length: 6 }, () => checkout(ids.cashier1, sale(ids.outlet1))),
      ...Array.from({ length: 6 }, () => waste),
    ])
    assert.deepEqual(deadlocks(results), [])
    assert.equal(oks(results).length, 6, "exactly the 6 pieces leave stock, by sale or waste")
    assert.equal(await qty(ids.dada, ids.loc1), 0)
    await assertLedgerConsistent(ids.dada, ids.loc1)
  })
})

describe("concurrent shift close", () => {
  test("closing a shift while sales are in flight counts exactly the sales in that shift", async () => {
    await setStock(ids.dada, ids.loc2, 20, 2000)
    const shift = await one(
      `select id from cashier_shifts where cashier_id = $1 and status = 'open'`,
      [ids.cashier2]
    )
    const results = await race([
      ...Array.from({ length: 10 }, () => checkout(ids.cashier2, sale(ids.outlet2))),
      () => call(ids.cashier2, `select close_cashier_shift($1, 0, 'uji') as r`, [shift.id]),
    ])
    const closed = results.at(-1)
    assert.ok(closed.ok, closed.error?.message)

    const { cash } = await one(
      `select coalesce(sum(p.amount), 0)::float8 as cash from sale_payments p join sales s on s.id = p.sale_id
       where s.shift_id = $1 and p.payment_method = 'cash'`,
      [shift.id]
    )
    const row = await one(`select expected_cash::float8 as expected from cashier_shifts where id = $1`, [shift.id])
    assert.equal(row.expected, cash, "expected cash equals the cash sales recorded in the shift")

    // Sales that lost the race were rejected, not booked to a closed shift.
    for (const f of fails(results.slice(0, -1))) assert.match(f.error.message, /shift/i, f.error.message)
    const { late } = await one(
      `select count(*)::int as late from sales s join cashier_shifts c on c.id = s.shift_id
       where c.id = $1 and s.created_at > c.closed_at`,
      [shift.id]
    )
    assert.equal(late, 0)
  })
})

describe("concurrent stock transfers", () => {
  const createTransfer = (body) => mustCall(ids.owner, `select create_stock_transfer($1) as r`, [body])

  test("receiving the same transfer 5 times at once adds the stock once", async () => {
    await setStock(ids.dada, ids.locWh, 30, 2000)
    const before = await qty(ids.dada, ids.loc1)
    const { transfer_id } = await createTransfer({
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      dispatch: true,
      items: [{ inventory_item_id: ids.dada, quantity: 10 }],
    })
    const line = await one(`select id from stock_transfer_items where transfer_id = $1`, [transfer_id])
    const results = await race(
      Array.from({ length: 5 }, () => () =>
        call(ids.owner, `select receive_stock_transfer($1) as r`, [
          { transfer_id, items: [{ transfer_item_id: line.id, quantity_received: 10 }] },
        ])
      )
    )
    assert.equal(oks(results).length, 1, "only one receipt succeeds")
    assert.equal(await qty(ids.dada, ids.loc1), before + 10)
    await assertLedgerConsistent(ids.dada, ids.loc1)
  })

  test("two dispatches competing for the same source stock: one is refused", async () => {
    await setStock(ids.paha, ids.locWh, 10, 2500)
    const results = await race(
      [ids.loc1, ids.loc2].map((dest) => () =>
        call(ids.owner, `select create_stock_transfer($1) as r`, [
          {
            source_location_id: ids.locWh,
            destination_location_id: dest,
            dispatch: true,
            items: [{ inventory_item_id: ids.paha, quantity: 6 }],
          },
        ])
      )
    )
    assert.equal(oks(results).length, 1)
    assert.equal(await qty(ids.paha, ids.locWh), 4)
    await assertLedgerConsistent(ids.paha, ids.locWh)
  })
})

describe("concurrent refunds", () => {
  async function completedSale(quantity) {
    await setStock(ids.dada, ids.loc1, 20, 2000)
    const r = await mustCall(ids.cashier1, `select checkout_sale($1) as r`, [
      sale(ids.outlet1, {
        items: [{ product_id: ids.paketDada, quantity }],
        payments: [{ payment_method: "cash", amount: 22000 * quantity }],
        cash_received: 22000 * quantity,
      }),
    ])
    const item = await one(`select id from sale_items where sale_id = $1`, [r.sale_id])
    return { saleId: r.sale_id, itemId: item.id }
  }

  test("two managers approving the same refund at once: approved and restocked once", async () => {
    const { saleId, itemId } = await completedSale(2)
    const req = await mustCall(ids.cashier1, `select request_sale_refund($1) as r`, [
      { sale_id: saleId, reason: "Salah pesanan", items: [{ sale_item_id: itemId, quantity: 1 }] },
    ])
    const before = await qty(ids.dada, ids.loc1)
    const results = await race(
      [ids.owner, ids.admin, ids.owner, ids.admin].map((u) => () =>
        call(u, `select approve_sale_refund($1) as r`, [req.refund_id])
      )
    )
    assert.deepEqual(deadlocks(results), [])
    assert.equal(oks(results).length, 1)
    assert.equal(await qty(ids.dada, ids.loc1), before + 1)
    const { n } = await one(`select count(*)::int as n from cash_movements where source_id = $1`, [req.refund_id])
    assert.equal(n, 1, "cash paid out once")
  })

  test("simultaneous refund requests cannot exceed the quantity sold", async () => {
    const { saleId, itemId } = await completedSale(1)
    const results = await race(
      Array.from({ length: 6 }, () => () =>
        call(ids.cashier1, `select request_sale_refund($1) as r`, [
          { sale_id: saleId, reason: "Komplain", items: [{ sale_item_id: itemId, quantity: 1 }] },
        ])
      )
    )
    assert.equal(oks(results).length, 1)
    const { reserved } = await one(
      `select coalesce(sum(x.quantity), 0)::float8 as reserved from sale_refund_items x
       join sale_refunds r on r.id = x.refund_id where x.sale_item_id = $1 and r.status <> 'rejected'`,
      [itemId]
    )
    assert.equal(reserved, 1)
  })
})

describe("concurrent chicken processing", () => {
  test("two batches cutting from the same purchase cannot process more birds than bought", async () => {
    const template = randomUUID()
    await sql(`update chicken_cutting_templates set is_default = false`)
    await sql(`insert into chicken_cutting_templates (id, name, is_default) values ($1, 'Uji paralel', true)`, [template])
    await sql(
      `insert into chicken_cutting_template_items (template_id, inventory_item_id, default_quantity_per_chicken, cost_allocation_weight)
       values ($1, $2, 4, 1.5), ($1, $3, 2, 1.2)`,
      [template, ids.dada, ids.paha]
    )
    const purchase = await mustCall(ids.owner, `select record_chicken_purchase($1) as r`, [
      {
        supplier_id: ids.supplier,
        receiving_location_id: ids.locWh,
        whole_chicken_item_id: ids.wholeChicken,
        total_weight_kg: 12.5,
        total_chickens: 10,
        pricing_method: "per_kg",
        purchase_price: 30000,
        paid_amount: 0,
      },
    ])
    const birdsBefore = await qty(ids.wholeChicken, ids.locWh)
    const batch = () => () =>
      call(ids.owner, `select process_chicken_batch($1) as r`, [
        {
          purchase_id: purchase.purchase_id,
          template_id: template,
          processing_location_id: ids.locWh,
          whole_chicken_item_id: ids.wholeChicken,
          chickens_processed: 6,
          items: [
            { inventory_item_id: ids.dada, actual_quantity: 24, cost_allocation_weight: 1.5 },
            { inventory_item_id: ids.paha, actual_quantity: 12, cost_allocation_weight: 1.2 },
          ],
        },
      ])
    const results = await race([batch(), batch(), batch()])
    assert.deepEqual(deadlocks(results), [])
    assert.equal(oks(results).length, 1, fails(results).map((f) => f.error.message).join("; "))

    const detail = await one(
      `select remaining_chickens::int as remaining from chicken_purchase_details where purchase_id = $1`,
      [purchase.purchase_id]
    )
    assert.equal(detail.remaining, 4)
    assert.equal(await qty(ids.wholeChicken, ids.locWh), birdsBefore - 6)
    await assertLedgerConsistent(ids.wholeChicken, ids.locWh)
  })
})

describe("duplicate submissions racing each other", () => {
  // Each submission is sent 8 times at once with the same key: every call
  // must succeed (replays return the original) and exactly one row exists.
  async function assertSingle(userId, fn, body, countSql) {
    const results = await race(Array.from({ length: 8 }, () => () => call(userId, `select ${fn}($1) as r`, [body])))
    assert.equal(oks(results).length, 8, fails(results).map((f) => f.error.message).join("; "))
    const { n } = await one(countSql)
    assert.equal(n, 1)
  }

  test("expense", async () => {
    const cat = await one(`select id from expense_categories order by sort_order limit 1`)
    const key = randomUUID()
    await assertSingle(ids.owner, "create_expense", {
      idempotency_key: key, outlet_id: ids.outlet1, category_id: cat.id,
      expense_date: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }),
      description: "Listrik", amount: 150000, payment_method: "cash",
    }, `select count(*)::int as n from expenses where idempotency_key = '${key}'`)
    const { n } = await one(
      `select count(*)::int as n from cash_movements m join expenses e on e.id = m.source_id where e.idempotency_key = '${key}'`
    )
    assert.equal(n, 1, "cash paid out once")
  })

  test("hold order", async () => {
    const id = randomUUID()
    await assertSingle(ids.cashier1, "hold_pos_order", {
      id, outlet_id: ids.outlet1, order_type: "dine_in", lines: [{ product_id: ids.paketDada, quantity: 1 }],
    }, `select count(*)::int as n from held_orders where id = '${id}'`)
  })

  test("waste", async () => {
    await setStock(ids.kemasan, ids.loc1, 10, 500)
    const key = randomUUID()
    await assertSingle(ids.admin, "record_inventory_waste", {
      idempotency_key: key, location_id: ids.loc1, inventory_item_id: ids.kemasan, quantity: 2, reason: "bahan_baku_rusak",
    }, `select count(*)::int as n from inventory_wastes where idempotency_key = '${key}'`)
    assert.equal(await qty(ids.kemasan, ids.loc1), 8, "stock deducted once")
  })

  test("stock opname", async () => {
    const key = randomUUID()
    await assertSingle(ids.admin, "submit_stock_opname", {
      idempotency_key: key, location_id: ids.loc1,
      items: [{ inventory_item_id: ids.beras, actual_quantity: await qty(ids.beras, ids.loc1) }],
    }, `select count(*)::int as n from stock_opnames where idempotency_key = '${key}'`)
  })

  test("refund request", async () => {
    await setStock(ids.dada, ids.loc1, 5, 2000)
    const s = await mustCall(ids.cashier1, `select checkout_sale($1) as r`, [sale(ids.outlet1)])
    const item = await one(`select id from sale_items where sale_id = $1`, [s.sale_id])
    const key = randomUUID()
    await assertSingle(ids.cashier1, "request_sale_refund", {
      idempotency_key: key, sale_id: s.sale_id, reason: "Komplain", items: [{ sale_item_id: item.id, quantity: 1 }],
    }, `select count(*)::int as n from sale_refunds where idempotency_key = '${key}'`)
  })
})

describe("concurrent opening balances", () => {
  test("two documents opening the same item at once: one is refused, stock counted once", async () => {
    const doc = () => () =>
      call(ids.owner, `select record_opening_balance($1) as r`, [
        {
          idempotency_key: randomUUID(),
          location_id: ids.loc2,
          notes: "",
          items: [{ inventory_item_id: ids.kemasan, quantity: 50, unit_cost: 400 }],
        },
      ])
    const results = await race([doc(), doc(), doc()])
    assert.deepEqual(deadlocks(results), [])
    assert.equal(oks(results).length, 1, fails(results).map((f) => f.error.message).join("; "))
    for (const f of fails(results)) assert.match(f.error.message, /riwayat stok/)
    assert.equal(await qty(ids.kemasan, ids.loc2), 50)
    await assertLedgerConsistent(ids.kemasan, ids.loc2)
  })

  test("the same document sent 8 times at once is booked once", async () => {
    const body = {
      idempotency_key: randomUUID(),
      location_id: ids.locWh,
      notes: "",
      items: [{ inventory_item_id: ids.kemasan, quantity: 20, unit_cost: 400 }],
    }
    const results = await race(Array.from({ length: 8 }, () => () => call(ids.owner, `select record_opening_balance($1) as r`, [body])))
    assert.equal(oks(results).length, 8, fails(results).map((f) => f.error.message).join("; "))
    assert.equal(new Set(oks(results).map((r) => r.value.opening_balance_id)).size, 1)
    assert.equal(await qty(ids.kemasan, ids.locWh), 20)
  })
})
