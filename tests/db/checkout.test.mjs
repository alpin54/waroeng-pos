import { after, before, beforeEach, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, balance, createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  await openShift(db, ids.cashier1, ids.outlet1)
  await openShift(db, ids.cashier2, ids.outlet2)
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 20, 2000)
    await openingBalance(db, ids.paha, loc, 20, 2500)
    await openingBalance(db, ids.beras, loc, 5000, 12)
    await openingBalance(db, ids.kemasan, loc, 10, 500)
  }
})

after(async () => {
  await db?.close()
})

function payload(overrides = {}) {
  return {
    outlet_id: ids.outlet1,
    order_type: "dine_in",
    idempotency_key: randomUUID(),
    discount: 0,
    items: [{ product_id: ids.paketDada, quantity: 1 }],
    payments: [{ payment_method: "cash", amount: 22000 }],
    cash_received: 22000,
    ...overrides,
  }
}

const checkout = (userId, body) => rpc(db, userId, `select checkout_sale($1) as r`, [body]).then((row) => row.r)

describe("checkout_sale", () => {
  let start
  beforeEach(async () => {
    start = {
      dada: await balance(db, ids.dada, ids.loc1),
      beras: await balance(db, ids.beras, ids.loc1),
      kemasan: await balance(db, ids.kemasan, ids.loc1),
    }
  })

  test("deducts recipe stock with unit conversion and snapshots HPP", async () => {
    const result = await checkout(ids.cashier1, payload({ cash_received: 50000 }))

    assert.match(result.invoice_number, /^INV-\d{8}-\d{6}$/)
    assert.equal(Number(result.grand_total), 22000)
    assert.equal(Number(result.change_amount), 28000)

    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, start.dada.qty - 1)
    // 0.1 kg in the recipe = 100 g of stock.
    assert.equal((await balance(db, ids.beras, ids.loc1)).qty, start.beras.qty - 100)
    // Packaging applies to takeaway/delivery only.
    assert.equal((await balance(db, ids.kemasan, ids.loc1)).qty, start.kemasan.qty)

    const { rows } = await db.query(
      `select s.total_hpp::float8 as hpp, s.cashier_id, si.unit_hpp_snapshot::float8 as unit_hpp
       from sales s join sale_items si on si.sale_id = s.id where s.id = $1`,
      [result.sale_id]
    )
    // 1 x 2000 (dada) + 100 g x 12 (beras)
    assert.deepEqual(rows, [{ hpp: 3200, cashier_id: ids.cashier1, unit_hpp: 3200 }])
  })

  test("takeaway also deducts conditional packaging", async () => {
    await checkout(ids.cashier1, payload({ order_type: "takeaway" }))
    assert.equal((await balance(db, ids.kemasan, ids.loc1)).qty, start.kemasan.qty - 1)
  })

  test("ignores client prices and applies outlet price overrides", async () => {
    // Client claims Rp1, server charges the real price: payment of 1 is rejected.
    await assert.rejects(
      checkout(
        ids.cashier1,
        payload({
          items: [{ product_id: ids.paketDada, quantity: 1, unit_price: 1 }],
          payments: [{ payment_method: "qris", amount: 1 }],
          cash_received: null,
        })
      ),
      /Total pembayaran/
    )

    const result = await checkout(
      ids.cashier2,
      payload({
        outlet_id: ids.outlet2,
        payments: [{ payment_method: "qris", amount: 25000 }],
        cash_received: null,
      })
    )
    assert.equal(Number(result.grand_total), 25000)
    assert.equal(result.change_amount, null)
  })

  test("variants deduct the correct chicken part and add the price delta", async () => {
    const pahaBefore = await balance(db, ids.paha, ids.loc1)
    await checkout(
      ids.cashier1,
      payload({
        items: [{ product_id: ids.ayamSatuan, variant_id: ids.variantPaha, quantity: 2 }],
        payments: [{ payment_method: "cash", amount: 24000 }],
        cash_received: 24000,
      })
    )
    assert.equal((await balance(db, ids.paha, ids.loc1)).qty, pahaBefore.qty - 2)
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, start.dada.qty, "dada must not be touched")

    const result = await checkout(
      ids.cashier1,
      payload({
        items: [{ product_id: ids.ayamSatuan, variant_id: ids.variantDada, quantity: 1 }],
        payments: [{ payment_method: "cash", amount: 13000 }],
        cash_received: 13000,
      })
    )
    assert.equal(Number(result.grand_total), 13000)
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, start.dada.qty - 1)
  })

  test("is idempotent: replaying the same key does not sell twice", async () => {
    const body = payload()
    const first = await checkout(ids.cashier1, body)
    const second = await checkout(ids.cashier1, body)

    assert.equal(second.sale_id, first.sale_id)
    assert.equal(second.idempotent_replay, true)
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, start.dada.qty - 1)
  })

  test("rejects overselling and writes nothing", async () => {
    const { rows: before } = await db.query(`select count(*)::int as n from sales`)
    await assert.rejects(
      checkout(
        ids.cashier1,
        payload({
          items: [{ product_id: ids.paketDada, quantity: 1000 }],
          payments: [{ payment_method: "cash", amount: 22000000 }],
          cash_received: 22000000,
        })
      ),
      /Stok Dada Ayam tidak mencukupi/
    )
    const { rows: afterRows } = await db.query(`select count(*)::int as n from sales`)
    assert.equal(afterRows[0].n, before[0].n)
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, start.dada.qty)
  })

  test("validates payment amounts and discounts", async () => {
    await assert.rejects(checkout(ids.cashier1, payload({ cash_received: 10000 })), /Uang tunai/)
    await assert.rejects(
      checkout(ids.cashier1, payload({ discount: 30000, payments: [{ payment_method: "cash", amount: 1 }] })),
      /Diskon tidak boleh melebihi/
    )
    const result = await checkout(
      ids.cashier1,
      payload({ discount: 2000, payments: [{ payment_method: "cash", amount: 20000 }], cash_received: 20000 })
    )
    assert.equal(Number(result.grand_total), 20000)
  })

  test("cashiers cannot sell for an outlet they are not assigned to", async () => {
    await assert.rejects(
      checkout(ids.cashier1, payload({ outlet_id: ids.outlet2, payments: [{ payment_method: "cash", amount: 25000 }] })),
      /tidak memiliki akses/
    )
  })

  test("products disabled for an outlet cannot be sold there", async () => {
    await db.query(`insert into product_outlets (product_id, outlet_id, is_available) values ($1, $2, true)`, [
      ids.ayamSatuan,
      ids.outlet2,
    ])
    await assert.rejects(
      checkout(
        ids.cashier1,
        payload({
          items: [{ product_id: ids.ayamSatuan, variant_id: ids.variantPaha, quantity: 1 }],
          payments: [{ payment_method: "cash", amount: 12000 }],
        })
      ),
      /tidak tersedia di outlet ini/
    )
    await db.query(`delete from product_outlets where product_id = $1`, [ids.ayamSatuan])
  })
})

describe("POS availability and HPP confidentiality", () => {
  test("pos_product_availability returns servings per order type", async () => {
    const rows = await asUser(db, ids.cashier1, async () =>
      (
        await db.query(
          `select product_id, variant_id, for_order_type::text as order_type, available_quantity::float8 as qty
           from pos_product_availability($1) where product_id = $2 order by for_order_type`,
          [ids.outlet1, ids.paketDada]
        )
      ).rows
    )
    const dada = await balance(db, ids.dada, ids.loc1)
    const beras = await balance(db, ids.beras, ids.loc1)
    const kemasan = await balance(db, ids.kemasan, ids.loc1)
    const dineIn = Math.min(dada.qty, Math.floor(beras.qty / 100))
    assert.deepEqual(
      rows.map((r) => [r.order_type, r.qty]),
      [
        ["dine_in", dineIn],
        ["takeaway", Math.min(dineIn, kemasan.qty)],
        ["delivery", Math.min(dineIn, kemasan.qty)],
      ]
    )

    const other = await asUser(db, ids.cashier1, async () =>
      (await db.query(`select * from pos_product_availability($1)`, [ids.outlet2])).rows
    )
    assert.equal(other.length, 0, "no data for outlets the cashier cannot access")
  })

  test("cashiers can read their sales but not HPP columns", async () => {
    await asUser(db, ids.cashier1, async () => {
      const { rows } = await db.query(`select invoice_number, grand_total from sales limit 1`)
      assert.equal(rows.length, 1)
    })
    await assert.rejects(
      asUser(db, ids.cashier1, () => db.query(`select total_hpp from sales`)),
      /permission denied/
    )
    await assert.rejects(
      asUser(db, ids.cashier1, () => db.query(`select unit_hpp_snapshot from sale_items`)),
      /permission denied/
    )
    await asUser(db, ids.cashier2, async () => {
      const { rows } = await db.query(`select outlet_id from sales`)
      assert.ok(rows.every((r) => r.outlet_id === ids.outlet2), "outlet isolation")
    })
  })
})

describe("user provisioning", () => {
  test("self-declared roles in user metadata are ignored", async () => {
    const attacker = randomUUID()
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'x@test', $2)`, [
      attacker,
      { full_name: "X", role: "owner" },
    ])
    const { rows } = await db.query(`select role::text, is_active from profiles where id = $1`, [attacker])
    assert.equal(rows[0].role, "cashier")
    // Self-registered accounts start inactive until an owner/admin sets them up.
    assert.equal(rows[0].is_active, false)
  })
})
