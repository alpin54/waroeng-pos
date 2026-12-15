import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"

import { balance, createDb, ids, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
})

after(async () => {
  await db?.close()
})

const purchase = (userId, payload) =>
  rpc(db, userId, `select record_other_purchase($1) as r`, [payload]).then((row) => row.r)

describe("record_other_purchase", () => {
  test("converts purchase units and allocates header costs into inventory value", async () => {
    const result = await purchase(ids.admin, {
      supplier_id: ids.supplier,
      receiving_location_id: ids.loc1,
      additional_costs: 3000, // ongkir
      discount: 1000,
      paid_amount: 0,
      items: [
        // 10 kg @ 12.000 = 120.000 -> 10.000 g
        { inventory_item_id: ids.beras, quantity: 10, unit_id: ids.unitKg, unit_price: 12000 },
        // 100 pcs @ 800 = 80.000
        { inventory_item_id: ids.kemasan, quantity: 100, unit_id: ids.unitPcs, unit_price: 800 },
        // client-sent base_quantity must be ignored
      ].map((i) => ({ ...i, base_quantity: 1 })),
    })

    assert.equal(Number(result.total_cost), 202000)
    assert.equal(result.payment_status, "unpaid")

    const beras = await balance(db, ids.beras, ids.loc1)
    const kemasan = await balance(db, ids.kemasan, ids.loc1)
    assert.equal(beras.qty, 10000)
    assert.equal(kemasan.qty, 100)
    // Net +2.000 split 60/40 by value: beras 121.200, kemasan 80.800.
    assert.equal(beras.cost, 12.12)
    assert.equal(kemasan.cost, 808)

    const { rows } = await db.query(
      `select sum(total_cost)::float8 as v, max(created_by::text) as by from inventory_movements where reference_id = $1`,
      [result.purchase_id]
    )
    assert.equal(rows[0].v, 202000, "inventory value booked equals purchase total")
    assert.equal(rows[0].by, ids.admin)
  })

  test("records payments and derives payment status", async () => {
    const result = await purchase(ids.owner, {
      supplier_id: ids.supplier,
      receiving_location_id: ids.locWh,
      payment_method: "bank_transfer",
      paid_amount: 5000,
      items: [{ inventory_item_id: ids.kemasan, quantity: 20, unit_id: ids.unitPcs, unit_price: 500 }],
    })
    assert.equal(result.payment_status, "partial")
    const { rows } = await db.query(
      `select payment_method::text, amount::float8 from purchase_payments where purchase_id = $1`,
      [result.purchase_id]
    )
    assert.deepEqual(rows, [{ payment_method: "bank_transfer", amount: 5000 }])

    await assert.rejects(
      purchase(ids.owner, {
        supplier_id: ids.supplier,
        receiving_location_id: ids.locWh,
        paid_amount: 999999,
        items: [{ inventory_item_id: ids.kemasan, quantity: 1, unit_id: ids.unitPcs, unit_price: 500 }],
      }),
      /melebihi total/
    )
  })

  test("rejects units without a conversion and unauthorised callers", async () => {
    await assert.rejects(
      purchase(ids.admin, {
        supplier_id: ids.supplier,
        receiving_location_id: ids.loc1,
        items: [{ inventory_item_id: ids.kemasan, quantity: 1, unit_id: ids.unitKg, unit_price: 500 }],
      }),
      /Konversi satuan/
    )
    await assert.rejects(
      purchase(ids.cashier1, {
        supplier_id: ids.supplier,
        receiving_location_id: ids.loc1,
        items: [{ inventory_item_id: ids.kemasan, quantity: 1, unit_id: ids.unitPcs, unit_price: 500 }],
      }),
      /owner atau admin/
    )
    // Admin is not assigned to outlet 2.
    await assert.rejects(
      purchase(ids.admin, {
        supplier_id: ids.supplier,
        receiving_location_id: ids.loc2,
        items: [{ inventory_item_id: ids.kemasan, quantity: 1, unit_id: ids.unitPcs, unit_price: 500 }],
      }),
      /Lokasi penerimaan/
    )
  })
})

describe("save_product_recipe", () => {
  const recipeItems = async (productId, variantId) =>
    (
      await db.query(
        `select ri.inventory_item_id, ri.quantity::float8 as qty, ri.applies_to_order_types::text[] as types
         from product_recipes r join product_recipe_items ri on ri.recipe_id = r.id
         where r.product_id = $1 and r.variant_id is not distinct from $2 and r.is_active
         order by ri.inventory_item_id`,
        [productId, variantId]
      )
    ).rows

  test("replaces recipe items atomically", async () => {
    await rpc(db, ids.admin, `select save_product_recipe($1, null, $2)`, [
      ids.paketDada,
      [
        { inventory_item_id: ids.dada, quantity: 1, unit_id: ids.unitPcs },
        { inventory_item_id: ids.beras, quantity: 150, unit_id: ids.unitGram },
      ],
    ])
    assert.deepEqual(
      (await recipeItems(ids.paketDada, null)).map((r) => [r.inventory_item_id, r.qty]),
      [
        [ids.dada, 1],
        [ids.beras, 150],
      ]
    )

    // A failing save (bad unit) leaves the previous recipe untouched.
    await assert.rejects(
      rpc(db, ids.admin, `select save_product_recipe($1, null, $2)`, [
        ids.paketDada,
        [{ inventory_item_id: ids.dada, quantity: 1, unit_id: ids.unitKg }],
      ]),
      /Konversi satuan/
    )
    assert.equal((await recipeItems(ids.paketDada, null)).length, 2)
  })

  test("variant recipes are independent and validated", async () => {
    await rpc(db, ids.owner, `select save_product_recipe($1, $2, $3)`, [
      ids.ayamSatuan,
      ids.variantPaha,
      [{ inventory_item_id: ids.paha, quantity: 1, unit_id: ids.unitPcs, applies_to_order_types: ["takeaway"] }],
    ])
    assert.deepEqual(await recipeItems(ids.ayamSatuan, ids.variantPaha), [
      { inventory_item_id: ids.paha, qty: 1, types: ["takeaway"] },
    ])
    assert.equal((await recipeItems(ids.ayamSatuan, ids.variantDada))[0].inventory_item_id, ids.dada)

    await assert.rejects(
      rpc(db, ids.owner, `select save_product_recipe($1, $2, '[]')`, [ids.paketDada, ids.variantPaha]),
      /Varian tidak sesuai/
    )
    await assert.rejects(
      rpc(db, ids.cashier1, `select save_product_recipe($1, null, '[]')`, [ids.paketDada]),
      /owner atau admin/
    )
  })

  test("an empty recipe removes stock tracking for the product", async () => {
    await rpc(db, ids.admin, `select save_product_recipe($1, $2, '[]')`, [ids.ayamSatuan, ids.variantDada])
    assert.equal((await recipeItems(ids.ayamSatuan, ids.variantDada)).length, 0)
  })
})

describe("save_product and cost estimates", () => {
  test("creates a product with outlet rules and variants, then updates it", async () => {
    const { r } = await rpc(db, ids.admin, `select save_product($1) as r`, [
      {
        sku: "TAHU",
        name: "Tahu Goreng",
        selling_price: 3000,
        outlets: [
          { outlet_id: ids.outlet1, is_available: true, selling_price: 3500 },
          { outlet_id: ids.outlet2, is_available: false },
        ],
        variants: [{ name: "Original", price_delta: 0 }, { name: "Pedas", price_delta: 500 }],
      },
    ])
    const productId = r.product_id
    const { rows: variants } = await db.query(
      `select id, name, is_active from product_variants where product_id = $1 order by name`,
      [productId]
    )
    assert.deepEqual(variants.map((v) => v.name), ["Original", "Pedas"])

    await rpc(db, ids.admin, `select save_product($1)`, [
      {
        id: productId,
        sku: "TAHU",
        name: "Tahu Goreng Crispy",
        selling_price: 3200,
        outlets: [],
        variants: [{ id: variants[0].id, name: "Original", price_delta: 0 }],
      },
    ])
    const { rows: after } = await db.query(
      `select name, is_active from product_variants where product_id = $1 order by name`,
      [productId]
    )
    assert.deepEqual(after, [
      { name: "Original", is_active: true },
      { name: "Pedas", is_active: false },
    ])
    const { rows: rules } = await db.query(`select count(*)::int as n from product_outlets where product_id = $1`, [productId])
    assert.equal(rules[0].n, 0)

    await assert.rejects(
      rpc(db, ids.admin, `select save_product($1)`, [{ sku: "tahu", name: "Dup", selling_price: 1 }]),
      /sudah digunakan/
    )
    await assert.rejects(
      rpc(db, ids.cashier1, `select save_product($1)`, [{ sku: "X", name: "X", selling_price: 1 }]),
      /owner atau admin/
    )
  })

  test("estimates HPP for owners/admins only", async () => {
    // Paket Dada recipe at this point: 1 dada + 150 g beras (saved above).
    await db.query(`select record_inventory_movement($1, $2, 'opening_balance', 10, 2000, 'test', null, $3)`, [
      ids.dada,
      ids.loc2,
      ids.owner,
    ])
    const rows = await rpc(db, ids.admin, `select json_agg(e) as r from product_cost_estimates() e where product_id = $1`, [
      ids.paketDada,
    ])
    const beras = await balance(db, ids.beras, ids.loc1)
    assert.equal(Number(rows.r[0].dine_in_cost), Math.round((2000 + 150 * beras.cost) * 100) / 100)

    const cashier = await rpc(db, ids.cashier1, `select count(*)::int as n from product_cost_estimates()`)
    assert.equal(cashier.n, 0)
  })
})
