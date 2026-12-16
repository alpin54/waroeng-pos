import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
})

after(async () => {
  await db?.close()
})

const hold = (user, body) => rpc(db, user, `select hold_pos_order($1) as r`, [body]).then((row) => row.r)
const resume = (user, id) => rpc(db, user, `select resume_held_order($1) as r`, [id]).then((row) => row.r)
const cancel = (user, id, reason = null) => rpc(db, user, `select cancel_held_order($1, $2) as r`, [id, reason])

function order(extra = {}) {
  return {
    id: randomUUID(),
    outlet_id: ids.outlet1,
    order_type: "dine_in",
    table_number: " 7 ",
    label: "Pak Budi",
    order_notes: "pedas",
    discount: 2000,
    lines: [
      { product_id: ids.paketDada, variant_id: null, quantity: 2, notes: "sambal dipisah" },
      { product_id: ids.ayamSatuan, variant_id: ids.variantPaha, quantity: 1 },
    ],
    ...extra,
  }
}

async function heldRow(id) {
  const { rows } = await db.query(`select * from held_orders where id = $1`, [id])
  return rows[0]
}

describe("held orders", () => {
  test("hold normalises the snapshot from the catalogue and is idempotent", async () => {
    const body = order()
    const first = await hold(ids.cashier1, body)
    assert.equal(first.replayed, false)
    const again = await hold(ids.cashier1, body)
    assert.equal(again.replayed, true)

    const row = await heldRow(body.id)
    assert.equal(row.status, "held")
    assert.equal(row.table_number, "7")
    assert.equal(row.label, "Pak Budi")
    assert.equal(row.item_count, 3)
    assert.equal(row.cart_snapshot.discount, 2000)
    assert.equal(row.cart_snapshot.lines.length, 2)
    assert.equal(row.cart_snapshot.lines[0].notes, "sambal dipisah")
    assert.match(row.cart_snapshot.lines[1].name, / - /)
    assert.equal(row.cart_snapshot.lines[0].unit_price, undefined, "prices are not stored")

    // Same id reused by someone else is refused.
    await assert.rejects(hold(ids.owner, body), /sudah dipakai/)
  })

  test("invalid carts are rejected", async () => {
    await assert.rejects(hold(ids.cashier1, order({ lines: [] })), /kosong/)
    await assert.rejects(
      hold(ids.cashier1, order({ lines: [{ product_id: ids.paketDada, quantity: 1.5 }] })),
      /bilangan bulat/
    )
    await assert.rejects(
      hold(ids.cashier1, order({ lines: [{ product_id: ids.paketDada, quantity: 0 }] })),
      /bilangan bulat/
    )
    await assert.rejects(
      hold(ids.cashier1, order({ lines: [{ product_id: randomUUID(), quantity: 1 }] })),
      /Produk tidak ditemukan/
    )
    // Variant of a different product.
    await assert.rejects(
      hold(ids.cashier1, order({ lines: [{ product_id: ids.paketDada, variant_id: ids.variantPaha, quantity: 1 }] })),
      /Varian/
    )
    await assert.rejects(hold(ids.cashier1, order({ discount: -1 })), /negatif/)
  })

  test("table number is dropped for non dine-in orders", async () => {
    const body = order({ order_type: "takeaway" })
    await hold(ids.cashier1, body)
    assert.equal((await heldRow(body.id)).table_number, null)
  })

  test("outlet isolation for hold, resume and cancel", async () => {
    await assert.rejects(hold(ids.cashier1, order({ outlet_id: ids.outlet2 })), /tidak memiliki akses/)
    const body = order({ outlet_id: ids.outlet2 })
    await hold(ids.cashier2, body)
    await assert.rejects(resume(ids.cashier1, body.id), /tidak ditemukan/)
    await assert.rejects(cancel(ids.cashier1, body.id), /tidak ditemukan/)
    // Not visible through RLS either.
    const visible = await asUser(db, ids.cashier1, async () =>
      (await db.query(`select id from held_orders where id = $1`, [body.id])).rows
    )
    assert.equal(visible.length, 0)
  })

  test("an order can be resumed exactly once, by another cashier of the outlet", async () => {
    await db.query(`insert into user_outlets (user_id, outlet_id) values ($1, $2) on conflict do nothing`, [
      ids.cashier2,
      ids.outlet1,
    ])
    const body = order()
    await hold(ids.cashier1, body)

    const resumed = await resume(ids.cashier2, body.id)
    assert.equal(resumed.order_type, "dine_in")
    assert.equal(resumed.cart.lines.length, 2)
    await assert.rejects(resume(ids.cashier1, body.id), /sudah dilanjutkan/)
    await assert.rejects(cancel(ids.cashier1, body.id), /sudah dilanjutkan/)

    const row = await heldRow(body.id)
    assert.equal(row.status, "resumed")
    assert.equal(row.resumed_by, ids.cashier2)
    const { rows } = await db.query(`select 1 from audit_logs where action = 'held_order.resume' and entity_id = $1`, [
      body.id,
    ])
    assert.equal(rows.length, 1)
    await db.query(`delete from user_outlets where user_id = $1 and outlet_id = $2`, [ids.cashier2, ids.outlet1])
  })

  test("cancel is audited and final", async () => {
    const body = order()
    await hold(ids.cashier1, body)
    await cancel(ids.cashier1, body.id, "pelanggan batal")
    const row = await heldRow(body.id)
    assert.equal(row.status, "cancelled")
    assert.equal(row.cancel_reason, "pelanggan batal")
    await assert.rejects(resume(ids.cashier1, body.id), /sudah dilanjutkan atau dibatalkan/)
    const { rows } = await db.query(`select 1 from audit_logs where action = 'held_order.cancel' and entity_id = $1`, [
      body.id,
    ])
    assert.equal(rows.length, 1)
  })

  test("the number of held orders per outlet is capped", async () => {
    await db.query(`update app_settings set value = '1'::jsonb where key = 'pos.max_held_orders'`)
    await db.query(`update held_orders set status = 'cancelled' where outlet_id = $1 and status = 'held'`, [ids.outlet1])
    await hold(ids.cashier1, order())
    await assert.rejects(hold(ids.cashier1, order()), /Terlalu banyak/)
    await db.query(`update app_settings set value = '30'::jsonb where key = 'pos.max_held_orders'`)
  })

  test("direct writes are denied", async () => {
    await assert.rejects(
      asUser(db, ids.cashier1, () =>
        db.query(
          `insert into held_orders (outlet_id, cashier_id, order_type, cart_snapshot) values ($1, $2, 'dine_in', '{}')`,
          [ids.outlet1, ids.cashier1]
        )
      ),
      /permission denied/
    )
    await assert.rejects(
      asUser(db, ids.cashier1, () => db.query(`update held_orders set status = 'held'`)),
      /permission denied/
    )
    await assert.rejects(
      asUser(db, ids.cashier1, () => db.query(`select _require_active_user()`)),
      /permission denied/
    )
  })
})
