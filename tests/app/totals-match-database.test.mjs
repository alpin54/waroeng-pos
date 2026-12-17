// The POS and the purchase form preview totals in the browser; the database
// recomputes them when the document is saved. If the two ever disagree, the
// cashier quotes one amount and the receipt shows another. These tests run
// both on the same inputs (random baskets and settings) and require equality.

import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, openShift, openingBalance, rpc } from "../db/harness.mjs"
import { cartTotals } from "@/stores/pos-cart-store"
import { purchaseTotals } from "@/lib/validations/other-purchase"

let db

// Deterministic pseudo-random numbers so a failure can be reproduced.
function rng(seed) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

before(async () => {
  db = await createDb()
  await openShift(db, ids.cashier1, ids.outlet1)
  await openShift(db, ids.owner, ids.outlet1)
  for (const item of [ids.dada, ids.paha]) await openingBalance(db, item, ids.loc1, 100000, 2000)
  await openingBalance(db, ids.beras, ids.loc1, 10000000, 12)
})

after(async () => {
  await db?.close()
})

const settings = (values) => rpc(db, ids.owner, `select update_app_settings($1) as r`, [values])

// Outlet 1 catalogue prices as the POS shows them (see the harness fixture).
const CATALOGUE = [
  { productId: ids.paketDada, variantId: null, unitPrice: 22000 },
  { productId: ids.ayamSatuan, variantId: ids.variantDada, unitPrice: 13000 },
  { productId: ids.ayamSatuan, variantId: ids.variantPaha, unitPrice: 12000 },
]

async function checkoutAs(user, lines, discount, grandTotal) {
  const { r } = await rpc(db, user, `select checkout_sale($1) as r`, [
    {
      outlet_id: ids.outlet1,
      order_type: "dine_in",
      idempotency_key: randomUUID(),
      discount,
      items: lines.map((l) => ({ product_id: l.productId, variant_id: l.variantId, quantity: l.quantity })),
      payments: [{ payment_method: "qris", amount: grandTotal }],
      cash_received: null,
    },
  ])
  const { rows } = await db.query(
    `select subtotal::float8, discount::float8, service_charge::float8, tax::float8, grand_total::float8
     from sales where id = $1`,
    [r.sale_id]
  )
  return rows[0]
}

describe("POS cart totals equal checkout_sale", () => {
  test("random baskets, discounts, service charge and tax rates", async () => {
    const rand = rng(20261217)
    const rates = [
      [0, 0],
      [5, 10],
      [7.5, 11],
      [10, 0],
      [0, 11],
      [2.75, 12.5],
      [20, 15],
      [3.33, 7.77],
    ]
    let compared = 0
    for (const [service, tax] of rates) {
      await settings({ "pos.service_charge_percent": service, "pos.tax_percent": tax })
      for (let i = 0; i < 6; i++) {
        const lines = CATALOGUE.filter(() => rand() < 0.7).map((c) => ({ ...c, quantity: 1 + Math.floor(rand() * 4) }))
        if (lines.length === 0) lines.push({ ...CATALOGUE[0], quantity: 1 })
        const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0)
        const discount = rand() < 0.5 ? 0 : Math.floor(rand() * subtotal * 0.3)

        const client = cartTotals(
          lines.map((l) => ({ ...l, key: "", name: "", notes: "" })),
          discount,
          { servicePercent: service, taxPercent: tax, maxDiscountPercent: null }
        )
        const server = await checkoutAs(ids.owner, lines, discount, client.grandTotal)
        const ctx = `service ${service}%, tax ${tax}%, subtotal ${subtotal}, discount ${discount}`
        assert.equal(server.subtotal, client.subtotal, ctx)
        assert.equal(server.service_charge, client.serviceCharge, ctx)
        assert.equal(server.tax, client.tax, ctx)
        assert.equal(server.grand_total, client.grandTotal, ctx)
        compared++
      }
    }
    assert.equal(compared, rates.length * 6)
    const { rows } = await db.query(`select count(*)::int as n, count(*) filter (where tax > 0 and service_charge > 0)::int as charged from sales`)
    assert.ok(rows[0].n >= compared && rows[0].charged > 10, JSON.stringify(rows[0]))
    await settings({ "pos.service_charge_percent": 0, "pos.tax_percent": 0 })
  })

  test("cashier discount cap: the largest discount the POS allows is accepted, one rupiah more is refused", async () => {
    for (const cap of [10, 12.5, 33.33]) {
      await settings({ "pos.cashier_max_discount_percent": cap })
      const lines = [{ ...CATALOGUE[1], quantity: 3 }] // 39.000
      const preview = (discount) =>
        cartTotals(lines.map((l) => ({ ...l, key: "", name: "", notes: "" })), discount, {
          servicePercent: 0,
          taxPercent: 0,
          maxDiscountPercent: cap,
        })
      const max = preview(0).maxDiscount
      assert.equal(preview(max).discountTooHigh, false)
      assert.equal(preview(max + 1).discountTooHigh, true)

      const ok = await checkoutAs(ids.cashier1, lines, max, preview(max).grandTotal)
      assert.equal(ok.discount, max, `cap ${cap}%`)
      await assert.rejects(checkoutAs(ids.cashier1, lines, max + 1, preview(max + 1).grandTotal), /batas kasir/, `cap ${cap}%`)
    }
    await settings({ "pos.cashier_max_discount_percent": 100 })
  })
})

describe("purchase form total equals record_other_purchase", () => {
  test("random lines with decimals, line discounts, extra costs and an invoice discount", async () => {
    const rand = rng(42)
    for (let i = 0; i < 25; i++) {
      const items = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => {
        const quantity = Math.round((0.1 + rand() * 20) * 1000) / 1000
        const unit_price = Math.round(rand() * 50000 * 100) / 100
        const discount = rand() < 0.4 ? Math.floor(quantity * unit_price * rand() * 0.2) : 0
        return { quantity, unit_price, discount }
      })
      const additional_costs = rand() < 0.5 ? Math.round(rand() * 20000) : 0
      const discount = rand() < 0.5 ? Math.floor(purchaseTotals({ items, additional_costs, discount: 0 }).total * 0.1 * rand()) : 0
      const client = purchaseTotals({ items, additional_costs, discount })

      const { r } = await rpc(db, ids.owner, `select record_other_purchase($1) as r`, [
        {
          supplier_id: ids.supplier,
          receiving_location_id: ids.loc1,
          paid_amount: 0,
          additional_costs,
          discount,
          items: items.map((it) => ({ inventory_item_id: ids.beras, unit_id: ids.unitKg, ...it })),
        },
      ])
      const { rows } = await db.query(`select subtotal::float8, total_cost::float8 from purchases where id = $1`, [
        r.purchase_id,
      ])
      const ctx = JSON.stringify({ items, additional_costs, discount })
      assert.equal(rows[0].subtotal, Math.round(client.subtotal * 100) / 100, ctx)
      assert.equal(rows[0].total_cost, Math.round(client.total * 100) / 100, ctx)
    }
  })
})
