import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"

import { createDb, ids, rpc } from "./harness.mjs"

let db
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())

before(async () => {
  db = await createDb()
})

after(async () => {
  await db?.close()
})

const chicken = (user, extra = {}) =>
  rpc(db, user, `select record_chicken_purchase($1) as r`, [
    {
      purchase_date: today,
      supplier_id: ids.supplier,
      receiving_location_id: ids.loc1,
      whole_chicken_item_id: ids.wholeChicken,
      total_weight_kg: 10,
      total_chickens: 8,
      pricing_method: "per_kg",
      purchase_price: 30000,
      ...extra,
    },
  ]).then((x) => x.r)

const pay = (user, id, amount, method = "bank_transfer", reference = null, date = null) =>
  rpc(db, user, `select record_purchase_payment($1, $2, $3, $4, $5) as r`, [id, amount, method, reference, date]).then((x) => x.r)

async function payments(id) {
  const { rows } = await db.query(
    `select payment_method, amount::float8 as amount from purchase_payments where purchase_id = $1 order by created_at`,
    [id]
  )
  return rows
}
const status = async (id) => (await db.query(`select payment_status from purchases where id = $1`, [id])).rows[0].payment_status

describe("chicken purchase payments", () => {
  test("paid_amount is recorded as a payment and drives the status", async () => {
    const r = await chicken(ids.admin, { paid_amount: 100000, payment_method: "cash", payment_reference: "NOTA-1" })
    assert.equal(Number(r.total_cost), 300000)
    assert.equal(r.payment_status, "partial")
    assert.deepEqual(await payments(r.purchase_id), [{ payment_method: "cash", amount: 100000 }])
  })

  test("legacy payment_status 'paid' means paid in full; 'partial' needs an amount", async () => {
    const r = await chicken(ids.admin, { payment_status: "paid", payment_method: "qris" })
    assert.equal(r.payment_status, "paid")
    assert.deepEqual(await payments(r.purchase_id), [{ payment_method: "qris", amount: 300000 }])
    await assert.rejects(chicken(ids.admin, { payment_status: "partial" }), /jumlah yang sudah dibayar/)
    const unpaid = await chicken(ids.admin, { payment_status: "unpaid" })
    assert.equal(unpaid.payment_status, "unpaid")
    assert.deepEqual(await payments(unpaid.purchase_id), [])
  })

  test("validation", async () => {
    await assert.rejects(chicken(ids.admin, { total_weight_kg: 0 }), /berat/)
    await assert.rejects(chicken(ids.admin, { purchase_price: -1 }), /Harga/)
    await assert.rejects(chicken(ids.admin, { discount: 400000 }), /Diskon/)
    await assert.rejects(chicken(ids.admin, { paid_amount: 400000 }), /melebihi/)
    await assert.rejects(chicken(ids.admin, { whole_chicken_item_id: ids.dada }), /ayam utuh/)
    await assert.rejects(chicken(ids.admin, { purchase_date: "2999-01-01" }), /masa depan/)
    await chicken(ids.admin, { invoice_number: "INV-AYAM-1" })
    await assert.rejects(chicken(ids.admin, { invoice_number: "INV-AYAM-1" }), /sudah digunakan/)
  })
})

describe("record_purchase_payment", () => {
  test("pays down an outstanding purchase until it is paid", async () => {
    const r = await chicken(ids.admin)
    const first = await pay(ids.admin, r.purchase_id, 120000, "bank_transfer", "TRF-1")
    assert.equal(first.payment_status, "partial")
    assert.equal(Number(first.outstanding), 180000)
    await assert.rejects(pay(ids.admin, r.purchase_id, 180001), /melebihi sisa tagihan/)
    await assert.rejects(pay(ids.admin, r.purchase_id, 0), /lebih dari 0/)
    await assert.rejects(pay(ids.admin, r.purchase_id, 10, "bitcoin"), /tidak valid/)
    await assert.rejects(pay(ids.admin, r.purchase_id, 10, "cash", null, "2999-01-01"), /masa depan/)
    await assert.rejects(pay(ids.admin, r.purchase_id, 10, "cash", null, "2020-01-01"), /sebelum tanggal pembelian/)
    const second = await pay(ids.admin, r.purchase_id, 180000, "cash")
    assert.equal(second.payment_status, "paid")
    assert.equal(await status(r.purchase_id), "paid")
    assert.equal((await payments(r.purchase_id)).length, 2)
    await assert.rejects(pay(ids.admin, r.purchase_id, 1), /melebihi sisa tagihan/)
    const { rows } = await db.query(`select count(*)::int as n from audit_logs where action = 'purchase.payment' and entity_id = $1`, [
      r.purchase_id,
    ])
    assert.equal(rows[0].n, 2)
  })

  test("payments appear in the cash flow report on their own date", async () => {
    const r = await chicken(ids.owner)
    await pay(ids.owner, r.purchase_id, 50000, "cash")
    const report = await rpc(db, ids.owner, `select cash_flow_report($1, $1, $2) as r`, [today, ids.outlet1]).then((x) => x.r)
    const purchasesOut = report.rows
      .filter((x) => x.source === "purchases")
      .reduce((s, x) => s + Number(x.amount), 0)
    const { rows } = await db.query(
      `select coalesce(sum(pp.amount), 0)::float8 as total from purchase_payments pp
       join purchases p on p.id = pp.purchase_id where p.receiving_location_id = $1`,
      [ids.loc1]
    )
    assert.equal(purchasesOut, rows[0].total)
  })

  test("access: cashiers and admins of other locations are refused", async () => {
    const r = await chicken(ids.owner, { receiving_location_id: ids.loc2 })
    await assert.rejects(pay(ids.cashier1, r.purchase_id, 1000), /owner atau admin/)
    await assert.rejects(pay(ids.admin, r.purchase_id, 1000), /tidak memiliki akses/)
    await pay(ids.owner, r.purchase_id, 1000)
  })
})
