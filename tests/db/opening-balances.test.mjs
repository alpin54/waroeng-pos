import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { balance, createDb, ids, openShift, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
})

after(async () => {
  await db?.close()
})

const record = (user, payload) =>
  rpc(db, user, `select record_opening_balance($1) as r`, [{ idempotency_key: randomUUID(), notes: "", ...payload }]).then(
    (x) => x.r
  )

describe("opening balances", () => {
  test("books starting stock at its cost, so the first sale has HPP", async () => {
    const r = await record(ids.admin, {
      location_id: ids.loc1,
      items: [
        { inventory_item_id: ids.dada, quantity: 30, unit_cost: 6500 },
        { inventory_item_id: ids.beras, quantity: 25000, unit_cost: 13.5 },
      ],
    })
    assert.match(r.document_number, /^SA-\d{8}-\d{6}$/)
    assert.equal(Number(r.total_value), 30 * 6500 + 25000 * 13.5)
    assert.deepEqual(await balance(db, ids.dada, ids.loc1), { qty: 30, cost: 6500 })

    const { rows } = await db.query(
      `select movement_type, reference_type, reference_id from inventory_movements where inventory_item_id = $1 and location_id = $2`,
      [ids.dada, ids.loc1]
    )
    assert.deepEqual(rows, [{ movement_type: "opening_balance", reference_type: "opening_balance", reference_id: r.opening_balance_id }])

    await openShift(db, ids.cashier1, ids.outlet1)
    const { r: sale } = await rpc(db, ids.cashier1, `select checkout_sale($1) as r`, [
      {
        outlet_id: ids.outlet1, order_type: "dine_in", idempotency_key: randomUUID(), discount: 0,
        items: [{ product_id: ids.paketDada, quantity: 1 }],
        payments: [{ payment_method: "cash", amount: 22000 }], cash_received: 22000,
      },
    ])
    const { rows: s } = await db.query(`select total_hpp::float8 as hpp from sales where id = $1`, [sale.sale_id])
    assert.equal(s[0].hpp, 6500 + 100 * 13.5)

    const { rows: audit } = await db.query(`select action from audit_logs where entity_id = $1`, [r.opening_balance_id])
    assert.deepEqual(audit, [{ action: "inventory.opening_balance" }])
  })

  test("is not a purchase, expense or cash movement", async () => {
    const { rows } = await db.query(
      `select (select count(*) from purchases)::int as p, (select count(*) from expenses)::int as e,
              (select count(*) from cash_movements where source_type not in ('sale'))::int as c`
    )
    assert.deepEqual(rows[0], { p: 0, e: 0, c: 0 })
  })

  test("only for items without stock history at that location", async () => {
    await assert.rejects(
      record(ids.owner, { location_id: ids.loc1, items: [{ inventory_item_id: ids.dada, quantity: 5, unit_cost: 6000 }] }),
      /sudah memiliki riwayat stok/
    )
    // The same item at another location is a fresh opening.
    await record(ids.owner, { location_id: ids.loc2, items: [{ inventory_item_id: ids.dada, quantity: 5, unit_cost: 6000 }] })
    assert.equal((await balance(db, ids.dada, ids.loc2)).qty, 5)
  })

  test("a rejected document leaves nothing behind", async () => {
    const before = await db.query(`select count(*)::int as n from opening_balances`)
    await assert.rejects(
      record(ids.owner, {
        location_id: ids.locWh,
        items: [
          { inventory_item_id: ids.kemasan, quantity: 10, unit_cost: 500 },
          { inventory_item_id: ids.paha, quantity: 10, unit_cost: 0 },
        ],
      }),
      /Harga pokok per satuan/
    )
    assert.equal((await balance(db, ids.kemasan, ids.locWh)).qty, 0)
    const after = await db.query(`select count(*)::int as n from opening_balances`)
    assert.equal(after.rows[0].n, before.rows[0].n)
  })

  test("validation: quantity, duplicates, empty", async () => {
    const one = (item) => record(ids.owner, { location_id: ids.locWh, items: [item] })
    await assert.rejects(one({ inventory_item_id: ids.paha, quantity: 0, unit_cost: 100 }), /harus lebih dari 0/)
    await assert.rejects(
      record(ids.owner, {
        location_id: ids.locWh,
        items: [
          { inventory_item_id: ids.paha, quantity: 1, unit_cost: 100 },
          { inventory_item_id: ids.paha, quantity: 2, unit_cost: 100 },
        ],
      }),
      /lebih dari sekali/
    )
    await assert.rejects(record(ids.owner, { location_id: ids.locWh, items: [] }), /minimal satu item/)
  })

  test("replaying the same key returns the original document", async () => {
    const payload = {
      idempotency_key: randomUUID(), notes: "", location_id: ids.locWh,
      items: [{ inventory_item_id: ids.paha, quantity: 12, unit_cost: 5000 }],
    }
    const a = (await rpc(db, ids.owner, `select record_opening_balance($1) as r`, [payload])).r
    const b = (await rpc(db, ids.owner, `select record_opening_balance($1) as r`, [payload])).r
    assert.equal(b.opening_balance_id, a.opening_balance_id)
    assert.equal(b.replayed, true)
    assert.equal((await balance(db, ids.paha, ids.locWh)).qty, 12)
  })

  test("access: cashiers never; admins only at their own locations", async () => {
    const item = { inventory_item_id: ids.kemasan, quantity: 1, unit_cost: 500 }
    await assert.rejects(record(ids.cashier1, { location_id: ids.loc1, items: [item] }), /owner atau admin/)
    await assert.rejects(record(ids.admin, { location_id: ids.loc2, items: [item] }), /akses ke lokasi/)
    // Direct writes are blocked.
    await assert.rejects(
      rpc(db, ids.owner, `insert into opening_balances (document_number, location_id, idempotency_key, created_by)
        values ('X', $1, $2, $3) returning id`, [ids.loc1, randomUUID(), ids.owner]),
      /permission denied/
    )
    // Admin sees documents for outlet 1 only.
    const { rows } = await db.query(`select count(*)::int as n from opening_balances where location_id = $1`, [ids.loc2])
    assert.ok(rows[0].n > 0)
    const seen = await rpc(db, ids.admin, `select count(*)::int as n from opening_balances where location_id = $1`, [ids.loc2])
    assert.equal(seen.n, 0)
  })
})
