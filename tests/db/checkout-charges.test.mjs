import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  await openShift(db, ids.cashier1, ids.outlet1)
  await openShift(db, ids.admin, ids.outlet1)
  await openingBalance(db, ids.dada, ids.loc1, 50, 2000)
  await openingBalance(db, ids.beras, ids.loc1, 50000, 12)
})

after(async () => {
  await db?.close()
})

const payload = (amount, overrides = {}) => ({
  outlet_id: ids.outlet1,
  order_type: "dine_in",
  idempotency_key: randomUUID(),
  discount: 0,
  items: [{ product_id: ids.paketDada, quantity: 2 }],
  payments: [{ payment_method: "qris", amount }],
  ...overrides,
})

const checkout = (user, body) => rpc(db, user, `select checkout_sale($1) as r`, [body]).then((row) => row.r)
const settings = (values) => rpc(db, ids.owner, `select update_app_settings($1) as r`, [values])

describe("service charge and tax", () => {
  test("are zero by default; client-sent amounts are ignored", async () => {
    const r = await checkout(ids.cashier1, payload(44000, { tax: 5000, service_charge: 9000 }))
    const { rows } = await db.query(`select tax::float8, service_charge::float8, grand_total::float8 from sales where id = $1`, [r.sale_id])
    assert.deepEqual(rows[0], { tax: 0, service_charge: 0, grand_total: 44000 })
  })

  test("are computed by the database from the owner's settings", async () => {
    await settings({ "pos.service_charge_percent": 5, "pos.tax_percent": 10 })
    // 2 × 22000 = 44000, discount 4000 → base 40000; service 2000; tax 10% × 42000 = 4200.
    await assert.rejects(checkout(ids.cashier1, payload(40000, { discount: 4000 })), /Total pembayaran/)
    const r = await checkout(ids.cashier1, payload(46200, { discount: 4000 }))
    const { rows } = await db.query(`select tax::float8, service_charge::float8, grand_total::float8 from sales where id = $1`, [r.sale_id])
    assert.deepEqual(rows[0], { tax: 4200, service_charge: 2000, grand_total: 46200 })
  })

  test("rounds to whole rupiah and a replay returns the original sale after settings change", async () => {
    await settings({ "pos.service_charge_percent": 0, "pos.tax_percent": 11 })
    // 22000 × 11% = 2420.
    const body = payload(24420, { items: [{ product_id: ids.paketDada, quantity: 1 }] })
    const first = await checkout(ids.cashier1, body)
    await settings({ "pos.tax_percent": 0 })
    const again = await checkout(ids.cashier1, body)
    assert.equal(again.sale_id, first.sale_id)
  })

  test("setting bounds are enforced", async () => {
    await assert.rejects(settings({ "pos.tax_percent": 16 }), /0–15/)
    await assert.rejects(settings({ "pos.service_charge_percent": -1 }), /0–20/)
    await assert.rejects(settings({ "pos.cashier_max_discount_percent": 101 }), /0–100/)
    await assert.rejects(settings({ "pos.tax_percent": "10" }), /harus berupa angka/)
  })
})

describe("cashier discount limit", () => {
  test("cashiers are capped; owners and admins are not", async () => {
    await settings({ "pos.cashier_max_discount_percent": 10 })
    // 10% of 44000 = 4400.
    await checkout(ids.cashier1, payload(39600, { discount: 4400 }))
    await assert.rejects(checkout(ids.cashier1, payload(39000, { discount: 5000 })), /melebihi batas kasir/)
    await checkout(ids.admin, payload(30000, { discount: 14000 }))
  })
})
