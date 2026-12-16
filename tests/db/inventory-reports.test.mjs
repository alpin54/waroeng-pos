import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { balance, createDb, ids, openingBalance, rpc } from "./harness.mjs"

let db
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())
const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() - 86_400_000))
const n = (v) => Number(v)
const call = (user, fn, args) =>
  rpc(db, user, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args).then((x) => x.r)

const s = {}

before(async () => {
  db = await createDb()

  // Opening stock, dated yesterday so it shows as the opening balance.
  await openingBalance(db, ids.dada, ids.loc1, 20, 2000)
  await openingBalance(db, ids.beras, ids.loc1, 5000, 12)
  await openingBalance(db, ids.dada, ids.locWh, 30, 2000)
  await db.query(
    `update inventory_movements set created_at = _jkt_start($1::date) + interval '10 hours' where movement_type = 'opening_balance'`,
    [yesterday]
  )

  // Cutting template: dada 4 / chicken (weight 1.5), paha 2 / chicken (weight 1.2).
  s.template = randomUUID()
  await db.query(`insert into chicken_cutting_templates (id, name, is_default) values ($1, 'Uji', true)`, [s.template])
  await db.query(
    `insert into chicken_cutting_template_items (template_id, inventory_item_id, default_quantity_per_chicken, cost_allocation_weight)
     values ($1, $2, 4, 1.5), ($1, $3, 2, 1.2)`,
    [s.template, ids.dada, ids.paha]
  )

  // Chicken purchase at the warehouse: 10 birds, 12.5 kg @ 30.000/kg = 375.000, paid.
  const cp = await call(ids.owner, "record_chicken_purchase", [
    {
      purchase_date: today,
      supplier_id: ids.supplier,
      receiving_location_id: ids.locWh,
      whole_chicken_item_id: ids.wholeChicken,
      total_weight_kg: 12.5,
      total_chickens: 10,
      pricing_method: "per_kg",
      purchase_price: 30000,
      paid_amount: 375000,
      payment_method: "bank_transfer",
    },
  ])
  s.chickenPurchase = cp.purchase_id

  // Cut 4 birds (cost 150.000): expected dada 16 / paha 8, actual 15 / 8, abnormal waste 5.000.
  await call(ids.owner, "process_chicken_batch", [
    {
      purchase_id: s.chickenPurchase,
      template_id: s.template,
      processing_location_id: ids.locWh,
      whole_chicken_item_id: ids.wholeChicken,
      chickens_processed: 4,
      abnormal_waste_cost: 5000,
      items: [
        { inventory_item_id: ids.dada, actual_quantity: 15, cost_allocation_weight: 1.5 },
        { inventory_item_id: ids.paha, actual_quantity: 8, cost_allocation_weight: 1.2 },
      ],
    },
  ])

  // Other purchase at outlet 1, unpaid: 10 kg beras @ 12.000 = 120.000.
  await call(ids.admin, "record_other_purchase", [
    {
      supplier_id: ids.supplier,
      receiving_location_id: ids.loc1,
      paid_amount: 0,
      items: [{ inventory_item_id: ids.beras, quantity: 10, unit_id: ids.unitKg, unit_price: 12000 }],
    },
  ])

  // Transfer warehouse -> outlet 1: 5 dada sent, 4 received.
  const tr = await call(ids.owner, "create_stock_transfer", [
    {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      dispatch: true,
      items: [{ inventory_item_id: ids.dada, quantity: 5 }],
    },
  ])
  const { rows: lines } = await db.query(`select id, unit_cost::float8 as c from stock_transfer_items where transfer_id = $1`, [
    tr.transfer_id,
  ])
  s.transferUnitCost = lines[0].c
  await call(ids.owner, "receive_stock_transfer", [
    { transfer_id: tr.transfer_id, items: [{ transfer_item_id: lines[0].id, quantity_received: 4, notes: "1 rusak" }] },
  ])

  // Approved stock opname at outlet 1 (rows only; the opname UI/RPC is separate): -2 dada @2.000, +100 g beras @12.
  const op = randomUUID()
  await db.query(
    `insert into stock_opnames (id, opname_number, location_id, opname_date, status, created_by)
     values ($1, 'OPN-UJI-1', $2, $3, 'approved', $4)`,
    [op, ids.loc1, today, ids.owner]
  )
  await db.query(
    `insert into stock_opname_items (opname_id, inventory_item_id, system_quantity, actual_quantity, unit_cost)
     values ($1, $2, 24, 22, 2000), ($1, $3, 15000, 15100, 12)`,
    [op, ids.dada, ids.beras]
  )

  // Waste at outlet 1: 3 dada @2.000.
  await db.query(
    `insert into inventory_wastes (inventory_item_id, location_id, quantity, unit_cost, reason, recorded_by)
     values ($1, $2, 3, 2000, 'ayam_basi', $3)`,
    [ids.dada, ids.loc1, ids.owner]
  )
})

after(async () => {
  await db?.close()
})

describe("purchase report", () => {
  test("totals and chicken averages", async () => {
    const r = await call(ids.owner, "purchase_report", [today, today, null])
    assert.equal(r.totals.count, 2)
    assert.equal(n(r.totals.total_cost), 375000 + 120000)
    assert.equal(n(r.totals.chicken_kg), 12.5)
    assert.equal(r.totals.chicken_birds, 10)
    assert.equal(n(r.totals.avg_price_per_kg), 30000)
    assert.equal(n(r.totals.avg_cost_per_bird), 37500)
    assert.equal(n(r.totals.avg_weight_per_bird), 1.25)
    assert.equal(n(r.totals.outstanding), 120000)
    assert.equal(r.chicken_purchases.length, 1)
    assert.equal(r.by_supplier.length, 1)
    assert.deepEqual(
      r.by_payment_status.map((x) => [x.status, n(x.outstanding)]),
      [
        ["unpaid", 120000],
        ["paid", 0],
      ],
      "enum order: unpaid, partial, paid"
    )
  })

  test("admin scope excludes the unassigned warehouse", async () => {
    const r = await call(ids.admin, "purchase_report", [today, today, null])
    assert.equal(r.totals.count, 1)
    assert.equal(n(r.totals.total_cost), 120000)
    await assert.rejects(call(ids.cashier1, "purchase_report", [today, today, ids.outlet1]), /owner atau admin/)
  })
})

describe("chicken processing report", () => {
  test("expected vs actual and cost allocation", async () => {
    const r = await call(ids.owner, "chicken_processing_report", [today, today, null])
    assert.equal(r.totals.batches, 1)
    assert.equal(r.totals.chickens_processed, 4)
    assert.equal(n(r.totals.batch_cost), 150000)
    assert.equal(n(r.totals.abnormal_waste_cost), 5000)
    assert.equal(n(r.totals.expected_pieces), 24)
    assert.equal(n(r.totals.actual_pieces), 23)
    assert.ok(Math.abs(n(r.totals.allocated_cost) - 145000) < 0.05, "allocated + waste = batch cost")
    const dada = r.by_part.find((p) => n(p.expected) === 16)
    assert.equal(n(dada.variance), -1)
    assert.equal(n(dada.variance_pct), -6.3)
    assert.equal(r.batches.length, 1)
    const adminView = await call(ids.admin, "chicken_processing_report", [today, today, null])
    assert.equal(adminView.totals.batches, 0)
  })
})

describe("inventory reports", () => {
  test("movement summary reconciles opening + movements = closing = balance", async () => {
    const rows = await call(ids.owner, "inventory_movement_report", [today, today, ids.outlet1])
    const dada = rows.find((r) => r.location === "Lokasi Outlet 1" && r.item.length && n(r.opening) === 20)
    assert.ok(dada, "dada at outlet 1 has opening 20")
    assert.equal(n(dada.transfer_in), 4)
    assert.equal(n(dada.closing), 24)
    assert.equal(n(dada.closing), (await balance(db, ids.dada, ids.loc1)).qty)

    const beras = rows.find((r) => r.location === "Lokasi Outlet 1" && n(r.opening) === 5000)
    assert.equal(n(beras.purchased), 10000)
    assert.equal(n(beras.closing), (await balance(db, ids.beras, ids.loc1)).qty)

    const wh = await call(ids.owner, "inventory_movement_report", [today, today, null])
    const whDada = wh.find((r) => r.location === "Gudang" && n(r.opening) === 30)
    assert.equal(n(whDada.produced), 15)
    assert.equal(n(whDada.transfer_out), 5)
    assert.equal(n(whDada.closing), (await balance(db, ids.dada, ids.locWh)).qty)
    const whole = wh.find((r) => r.type === "whole_chicken")
    assert.equal(n(whole.purchased), 10)
    assert.equal(n(whole.processed), 4)
    assert.equal(n(whole.closing), 6)

    const y = await call(ids.owner, "inventory_movement_report", [yesterday, yesterday, ids.outlet1])
    assert.ok(y.every((r) => n(r.opening) === 0))
  })

  test("valuation uses current balances and average cost", async () => {
    const rows = await call(ids.owner, "inventory_valuation_report", [ids.outlet1])
    for (const r of rows) assert.equal(r.location, "Lokasi Outlet 1")
    const beras = rows.find((r) => n(r.quantity) === 15000)
    const bal = await balance(db, ids.beras, ids.loc1)
    assert.ok(Math.abs(n(beras.value) - bal.qty * bal.cost) < 0.01)
    await db.query(`update inventory_items set min_stock_threshold = 100 where id = $1`, [ids.dada])
    const again = await call(ids.owner, "inventory_valuation_report", [ids.outlet1])
    assert.equal(again.find((r) => r.sku && n(r.quantity) === 24).low, true)
    await db.query(`update inventory_items set min_stock_threshold = 0 where id = $1`, [ids.dada])
  })

  test("transfers with shortfall value", async () => {
    const rows = await call(ids.owner, "stock_transfer_report", [today, today, null])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].status, "received")
    assert.equal(n(rows[0].quantity_sent), 5)
    assert.equal(n(rows[0].quantity_received), 4)
    assert.ok(Math.abs(n(rows[0].shortfall_value) - s.transferUnitCost) < 0.01)
    // Admin sees it because it enters outlet 1.
    assert.equal((await call(ids.admin, "stock_transfer_report", [today, today, null])).length, 1)
  })

  test("opname gain and loss value", async () => {
    const rows = await call(ids.owner, "stock_opname_report", [today, today, ids.outlet1])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].lines, 2)
    assert.equal(n(rows[0].loss_value), 4000)
    assert.equal(n(rows[0].gain_value), 1200)
    assert.equal(n(rows[0].net_value), -2800)
  })

  test("waste by reason, including transfer shortfalls", async () => {
    const rows = await call(ids.owner, "waste_report", [today, today, null])
    const basi = rows.find((r) => r.reason === "ayam_basi")
    assert.equal(n(basi.quantity), 3)
    assert.equal(n(basi.cost), 6000)
    const shortfall = rows.find((r) => r.reason === "lainnya")
    assert.equal(n(shortfall.quantity), 1, "transfer shortfall is booked as waste at the source")
    assert.equal(shortfall.location, "Gudang")
    const adminRows = await call(ids.admin, "waste_report", [today, today, null])
    assert.ok(adminRows.every((r) => r.location === "Lokasi Outlet 1"))
  })
})
