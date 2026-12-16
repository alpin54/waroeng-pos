import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db
const sales = []
const range = ["2000-01-01T00:00:00+07:00", "2100-01-01T00:00:00+07:00"]

async function sell(cashier, outlet, payments, extra = {}) {
  const { r } = await rpc(db, cashier, `select checkout_sale($1) as r`, [
    {
      outlet_id: outlet,
      order_type: "dine_in",
      idempotency_key: randomUUID(),
      items: [{ product_id: ids.paketDada, quantity: 1 }],
      payments,
      cash_received: payments.find((p) => p.payment_method === "cash")?.amount ?? null,
      ...extra,
    },
  ])
  sales.push(r)
  return r
}

before(async () => {
  db = await createDb()
  await openShift(db, ids.cashier1, ids.outlet1)
  await openShift(db, ids.cashier2, ids.outlet2)
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 20, 2000)
    await openingBalance(db, ids.beras, loc, 5000, 12)
  }
  await sell(ids.cashier1, ids.outlet1, [{ payment_method: "cash", amount: 22000 }])
  await sell(ids.cashier1, ids.outlet1, [{ payment_method: "qris", amount: 20000 }], { discount: 2000 })
  await sell(ids.cashier2, ids.outlet2, [{ payment_method: "cash", amount: 25000 }])

  const { rows } = await db.query(`select id from sale_items where sale_id = $1`, [sales[0].sale_id])
  await rpc(db, ids.admin, `select process_sale_refund($1)`, [
    {
      sale_id: sales[0].sale_id,
      reason: "salah pesan",
      items: [{ sale_item_id: rows[0].id, quantity: 1, refund_amount: 22000, restock: true }],
    },
  ])
})

after(async () => {
  await db?.close()
})

const summary = (userId, outletId = null) =>
  rpc(db, userId, `select sales_history_summary($1, $2, $3) as r`, [...range, outletId]).then((row) => row.r)

describe("sales_history_summary", () => {
  test("totals are scoped to the caller's outlets", async () => {
    const s = await summary(ids.cashier1)
    assert.equal(s.transactions, 2)
    assert.equal(Number(s.gross_sales), 42000)
    assert.equal(Number(s.discounts), 2000)
    assert.equal(Number(s.refunds), 22000)
    assert.equal(Number(s.net_sales), 20000)
    assert.deepEqual(
      Object.fromEntries(Object.entries(s.by_payment_method).map(([k, v]) => [k, Number(v)])),
      { cash: 22000, qris: 20000 }
    )

    const other = await summary(ids.cashier1, ids.outlet2)
    assert.equal(other.transactions, 0, "cashier 1 sees nothing from outlet 2")

    const owner = await summary(ids.owner)
    assert.equal(owner.transactions, 3)
  })
})

describe("log_receipt_reprint", () => {
  test("counts reprints and writes the audit log", async () => {
    assert.equal((await rpc(db, ids.cashier1, `select log_receipt_reprint($1) as n`, [sales[1].sale_id])).n, 1)
    assert.equal((await rpc(db, ids.cashier1, `select log_receipt_reprint($1) as n`, [sales[1].sale_id])).n, 2)
    const { rows } = await db.query(
      `select actor_id, outlet_id from audit_logs where action = 'sale.receipt_reprint' and entity_id = $1`,
      [sales[1].sale_id]
    )
    assert.equal(rows.length, 2)
    assert.equal(rows[0].actor_id, ids.cashier1)
    assert.equal(rows[0].outlet_id, ids.outlet1)
  })

  test("cannot reprint receipts from another outlet", async () => {
    await assert.rejects(
      rpc(db, ids.cashier1, `select log_receipt_reprint($1)`, [sales[2].sale_id]),
      /tidak ditemukan/
    )
  })
})

describe("v_staff_names", () => {
  test("exposes names only, to signed-in users", async () => {
    const rows = await asUser(db, ids.cashier1, async () =>
      (await db.query(`select * from v_staff_names where id = $1`, [ids.cashier2])).rows
    )
    assert.deepEqual(rows, [{ id: ids.cashier2, full_name: "Kasir 2" }])

    await db.exec(`set role anon`)
    try {
      await assert.rejects(db.query(`select * from v_staff_names`), /permission denied/)
    } finally {
      await db.exec(`reset role`)
    }
  })
})
