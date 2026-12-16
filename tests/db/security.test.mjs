import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, balance, createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db
let sale

before(async () => {
  db = await createDb()
  await openShift(db, ids.cashier1, ids.outlet1)
  await openingBalance(db, ids.dada, ids.loc1, 10, 2000)
  await openingBalance(db, ids.beras, ids.loc1, 1000, 12)
  sale = (
    await rpc(db, ids.cashier1, `select checkout_sale($1) as r`, [
      {
        outlet_id: ids.outlet1,
        order_type: "dine_in",
        idempotency_key: randomUUID(),
        items: [{ product_id: ids.paketDada, quantity: 1 }],
        payments: [{ payment_method: "cash", amount: 22000 }],
        cash_received: 22000,
      },
    ])
  ).r
})

after(async () => {
  await db?.close()
})

async function saleItemId() {
  const { rows } = await db.query(`select id from sale_items where sale_id = $1`, [sale.sale_id])
  return rows[0].id
}

describe("refunds", () => {
  test("a cashier cannot approve a refund by naming an admin as approver", async () => {
    await assert.rejects(
      rpc(db, ids.cashier1, `select process_sale_refund($1)`, [
        {
          sale_id: sale.sale_id,
          reason: "pelanggan batal",
          requested_by: ids.cashier1,
          approved_by: ids.admin,
          items: [{ sale_item_id: await saleItemId(), quantity: 1, refund_amount: 22000, restock: true }],
        },
      ]),
      /owner atau admin/
    )
    await assert.rejects(
      rpc(db, ids.cashier1, `select process_sale_refund_impl($1)`, [{ sale_id: sale.sale_id }]),
      /permission denied/
    )
  })

  test("an admin refund is attributed to the admin and restocks ingredients", async () => {
    const before = await balance(db, ids.dada, ids.loc1)
    await rpc(db, ids.admin, `select process_sale_refund($1)`, [
      {
        sale_id: sale.sale_id,
        reason: "salah input",
        approved_by: ids.owner, // ignored
        items: [{ sale_item_id: await saleItemId(), quantity: 1, refund_amount: 22000, restock: true }],
      },
    ])
    const { rows } = await db.query(`select approved_by, requested_by from sale_refunds where sale_id = $1`, [sale.sale_id])
    assert.deepEqual(rows, [{ approved_by: ids.admin, requested_by: ids.admin }])
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, before.qty + 1)
  })
})

describe("actor attribution", () => {
  test("chicken purchases are attributed to the caller, not the payload", async () => {
    const { r } = await rpc(db, ids.admin, `select record_chicken_purchase($1) as r`, [
      {
        purchase_date: "2026-12-16",
        supplier_id: ids.supplier,
        receiving_location_id: ids.locWh,
        whole_chicken_item_id: ids.wholeChicken,
        total_weight_kg: 12.5,
        total_chickens: 10,
        pricing_method: "per_kg",
        purchase_price: 30000,
        payment_status: "paid",
        created_by: ids.owner,
      },
    ])
    const { rows } = await db.query(`select created_by from purchases where id = $1`, [r.purchase_id])
    assert.equal(rows[0].created_by, ids.admin)

    await assert.rejects(
      rpc(db, ids.admin, `select record_chicken_purchase($1)`, [
        {
          purchase_date: "2026-12-16",
          supplier_id: ids.supplier,
          receiving_location_id: ids.loc2,
          whole_chicken_item_id: ids.wholeChicken,
          total_weight_kg: 1,
          total_chickens: 1,
          pricing_method: "per_kg",
          purchase_price: 30000,
        },
      ]),
      /Lokasi penerimaan/
    )
  })

  test("internal implementations are not callable over the API", async () => {
    for (const fn of ["record_chicken_purchase_impl($1)", "process_chicken_batch_impl($1)"]) {
      await assert.rejects(
        asUser(db, ids.owner, () => db.query(`select ${fn}`, [{}])),
        /permission denied/
      )
    }
  })
})
