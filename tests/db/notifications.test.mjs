import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 100, 2000)
    await openingBalance(db, ids.beras, loc, 50000, 12)
  }
  await openShift(db, ids.cashier1, ids.outlet1, 0)
  await openShift(db, ids.cashier2, ids.outlet2, 0)
})

after(async () => {
  await db?.close()
})

const notes = async (user) => (await rpc(db, user, `select my_notifications() as r`)).r.items
const find = async (user, kind) => (await notes(user)).find((n) => n.kind === kind)
const kinds = async (user) => (await notes(user)).map((n) => n.kind).sort()

async function sell(cashier, outlet) {
  const price = outlet === ids.outlet2 ? 25000 : 22000
  const { r } = await rpc(db, cashier, `select checkout_sale($1) as r`, [
    {
      outlet_id: outlet, order_type: "dine_in", idempotency_key: randomUUID(),
      items: [{ product_id: ids.paketDada, quantity: 1 }],
      payments: [{ payment_method: "cash", amount: price }], cash_received: price,
    },
  ])
  const { rows } = await db.query(`select id from sale_items where sale_id = $1`, [r.sale_id])
  return { saleId: r.sale_id, itemId: rows[0].id }
}

describe("my_notifications", () => {
  test("starts empty for every role", async () => {
    for (const user of [ids.owner, ids.admin, ids.cashier1, ids.cashier2]) {
      assert.deepEqual(await notes(user), [], user)
    }
  })

  test("pending refunds reach owner and the outlet's admin; the cashier sees only their own", async () => {
    const s2 = await sell(ids.cashier2, ids.outlet2)
    const req = await rpc(db, ids.cashier2, `select request_sale_refund($1) as r`, [
      { sale_id: s2.saleId, reason: "Salah input", items: [{ sale_item_id: s2.itemId, quantity: 1 }] },
    ])
    assert.equal((await find(ids.owner, "refund_pending"))?.count, 1)
    assert.equal(await find(ids.admin, "refund_pending"), undefined, "admin is not assigned to outlet 2")
    assert.equal((await find(ids.cashier2, "my_refund_pending"))?.count, 1)
    assert.deepEqual(await notes(ids.cashier1), [])

    await rpc(db, ids.owner, `select reject_sale_refund($1, $2) as r`, [req.r.refund_id, "Tidak sesuai"])
    assert.equal(await find(ids.owner, "refund_pending"), undefined)
    assert.equal(await find(ids.cashier2, "my_refund_pending"), undefined)
    assert.equal((await find(ids.cashier2, "my_refund_rejected"))?.count, 1, "the decision is reported back")
  })

  test("low stock and unpaid purchases follow the locations a manager can manage", async () => {
    await db.query(`update inventory_items set min_stock_threshold = 200 where id = $1`, [ids.dada])
    const owner = await find(ids.owner, "low_stock_chicken")
    const admin = await find(ids.admin, "low_stock_chicken")
    assert.equal(owner?.href, "/inventory/chicken-stock")
    assert.ok(owner.count > admin.count, "owner also counts outlet 2")
    await db.query(`update inventory_items set min_stock_threshold = 0 where id = $1`, [ids.dada])

    await rpc(db, ids.owner, `select record_other_purchase($1) as r`, [
      {
        supplier_id: ids.supplier, receiving_location_id: ids.loc2, paid_amount: 1000, payment_method: "cash",
        items: [{ inventory_item_id: ids.beras, quantity: 1, unit_id: ids.unitKg, unit_price: 12000 }],
      },
    ])
    const unpaid = await find(ids.owner, "purchase_unpaid")
    assert.equal(unpaid?.count, 1)
    assert.equal(Number(unpaid.amount), 11000, "amount still owed")
    assert.equal(await find(ids.admin, "purchase_unpaid"), undefined)
  })

  test("cashiers never receive stock, purchase or approval items", async () => {
    await db.query(`update inventory_items set min_stock_threshold = 1000000`)
    try {
      for (const cashier of [ids.cashier1, ids.cashier2]) {
        for (const kind of await kinds(cashier)) assert.match(kind, /^my_/, `${cashier} got ${kind}`)
      }
      assert.ok((await kinds(ids.owner)).includes("low_stock_items"))
    } finally {
      await db.query(`update inventory_items set min_stock_threshold = 0`)
    }
  })

  test("shifts left open: managers by outlet, the cashier for their own", async () => {
    await db.query(`update cashier_shifts set opened_at = now() - interval '20 hours' where cashier_id = $1`, [ids.cashier1])
    assert.equal((await find(ids.owner, "shift_overdue"))?.count, 1)
    assert.equal((await find(ids.admin, "shift_overdue"))?.count, 1, "admin is assigned to outlet 1")
    assert.equal((await find(ids.cashier1, "my_shift_long"))?.count, 1)
    assert.equal(await find(ids.cashier2, "my_shift_long"), undefined)
  })

  test("inactive users and anonymous callers are refused", async () => {
    await assert.rejects(db.query(`select my_notifications()`), /Sesi tidak valid|login/i, "no session")
    await db.query(`update profiles set is_active = false where id = $1`, [ids.cashier2])
    try {
      await assert.rejects(notes(ids.cashier2))
    } finally {
      await db.query(`update profiles set is_active = true where id = $1`, [ids.cashier2])
    }
  })
})
