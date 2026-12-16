import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())
const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date(Date.now() - 86_400_000))

// Scenario figures, filled in by before().
const f = {}

async function sell({ cashier = ids.cashier1, outlet = ids.outlet1, qty = 1, discount = 0, method = "cash" } = {}) {
  const price = outlet === ids.outlet2 ? 25000 : 22000
  const total = price * qty - discount
  const { r } = await rpc(db, cashier, `select checkout_sale($1) as r`, [
    {
      outlet_id: outlet,
      order_type: "dine_in",
      idempotency_key: randomUUID(),
      discount,
      items: [{ product_id: ids.paketDada, quantity: qty }],
      payments: [{ payment_method: method, amount: total }],
      cash_received: method === "cash" ? total : null,
    },
  ])
  const { rows } = await db.query(
    `select si.id, s.total_hpp::float8 as hpp from sale_items si join sales s on s.id = si.sale_id where s.id = $1`,
    [r.sale_id]
  )
  return { saleId: r.sale_id, itemId: rows[0].id, hpp: rows[0].hpp, total }
}

const refund = (payload) =>
  rpc(db, ids.owner, `select request_sale_refund($1) as r`, [{ auto_approve: true, reason: "Uji laporan", ...payload }]).then(
    (x) => x.r
  )
const report = (user, fn, args) =>
  rpc(db, user, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args).then((x) => x.r)
const n = (v) => Number(v)

before(async () => {
  db = await createDb()
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 100, 2000)
    await openingBalance(db, ids.beras, loc, 50000, 12)
  }
  await openShift(db, ids.cashier1, ids.outlet1, 0)
  await openShift(db, ids.cashier2, ids.outlet2, 0)

  // Outlet 1
  f.s1 = await sell({ qty: 2, discount: 4000 }) // 44000 - 4000 = 40000 cash
  f.s2 = await sell({ method: "qris" }) // 22000 qris
  f.s3 = await sell() // voided, restocked
  f.s4 = await sell() // voided, not restocked
  await refund({ sale_id: f.s1.saleId, kind: "refund", refund_method: "cash", items: [{ sale_item_id: f.s1.itemId, quantity: 1, restock: true }] })
  await refund({ sale_id: f.s3.saleId, kind: "void", restock: true })
  await refund({ sale_id: f.s4.saleId, kind: "void", restock: false })
  const { rows: restocked } = await db.query(
    `select coalesce(sum(m.total_cost), 0)::float8 as c from inventory_movements m
     join sale_refunds r on r.id = m.reference_id
     where m.movement_type = 'sales_return' and r.sale_id = $1`,
    [f.s1.saleId]
  )
  f.cogsReturned = restocked[0].c

  // Outlet 2 (admin has no access)
  f.s6 = await sell({ cashier: ids.cashier2, outlet: ids.outlet2 }) // 25000 cash

  // Expenses
  const { rows: cats } = await db.query(`select id from expense_categories where name = 'Listrik'`)
  const exp = (body) =>
    rpc(db, ids.owner, `select create_expense($1) as r`, [
      { idempotency_key: randomUUID(), expense_date: today, category_id: cats[0].id, description: "Uji", ...body },
    ]).then((x) => x.r.expense_id)
  await exp({ outlet_id: ids.outlet1, amount: 50000, payment_method: "cash" })
  await exp({ outlet_id: null, amount: 30000, payment_method: "bank_transfer" })
  await exp({ outlet_id: ids.outlet2, amount: 7000, payment_method: "cash" })
  const voided = await exp({ outlet_id: ids.outlet1, amount: 10000, payment_method: "cash" })
  await rpc(db, ids.owner, `select void_expense($1, 'salah input')`, [voided])

  // Inventory losses at outlet 1: waste 2 x 2000, opname -1 dada (2000) and +100 g beras (+1200).
  await db.query(
    `insert into inventory_wastes (inventory_item_id, location_id, quantity, unit_cost, reason, recorded_by)
     values ($1, $2, 2, 2000, 'ayam_rusak', $3)`,
    [ids.dada, ids.loc1, ids.owner]
  )
  await db.query(`select record_inventory_movement($1, $2, 'stock_opname', -1, 2000, 'test', null, $3, 'opname')`, [
    ids.dada,
    ids.loc1,
    ids.owner,
  ])
  await db.query(`select record_inventory_movement($1, $2, 'stock_opname', 100, 12, 'test', null, $3, 'opname')`, [
    ids.beras,
    ids.loc1,
    ids.owner,
  ])
})

after(async () => {
  await db?.close()
})

describe("financial report", () => {
  test("outlet P&L follows the specified formulas", async () => {
    const r = await report(ids.owner, "financial_report", [today, today, ids.outlet1])
    assert.equal(n(r.gross_sales), 66000, "void sales are excluded")
    assert.equal(n(r.discounts), 4000)
    assert.equal(n(r.sales_returns), 20000, "half of the discounted S1")
    assert.equal(n(r.net_sales), 42000)
    assert.equal(r.transactions, 2)
    assert.equal(n(r.cogs_sold), f.s1.hpp + f.s2.hpp)
    assert.ok(f.cogsReturned > 0)
    assert.equal(n(r.cogs_returned), f.cogsReturned)
    assert.equal(n(r.cogs), f.s1.hpp + f.s2.hpp - f.cogsReturned)
    assert.equal(n(r.gross_profit), 42000 - n(r.cogs))
    assert.equal(n(r.operating_expenses), 50000, "voided and central expenses excluded for one outlet")
    assert.equal(n(r.loss_waste), 4000)
    assert.equal(n(r.loss_stock_adjustment), 800)
    assert.equal(n(r.loss_void_not_restocked), f.s4.hpp, "unrestocked void cost is a loss")
    assert.equal(r.void_count, 2)
    assert.equal(n(r.inventory_losses), 4000 + 800 + f.s4.hpp)
    assert.equal(n(r.operating_profit), n(r.gross_profit) - 50000 - n(r.inventory_losses))
    assert.equal(r.includes_central, false)
  })

  test("all outlets adds the other outlet and central expenses (owner)", async () => {
    const r = await report(ids.owner, "financial_report", [today, today, null])
    assert.equal(n(r.gross_sales), 66000 + 25000)
    assert.equal(n(r.operating_expenses), 50000 + 30000 + 7000)
    assert.equal(r.includes_central, true)
  })

  test("admin 'all outlets' is limited to assigned outlets plus central", async () => {
    const r = await report(ids.admin, "financial_report", [today, today, null])
    assert.equal(n(r.gross_sales), 66000)
    assert.equal(n(r.operating_expenses), 50000 + 30000)
    await assert.rejects(report(ids.admin, "financial_report", [today, today, ids.outlet2]), /tidak memiliki akses/)
  })

  test("cashiers cannot call any report", async () => {
    for (const [fn, args] of [
      ["financial_report", [today, today, ids.outlet1]],
      ["dashboard_summary", [today, today, ids.outlet1]],
      ["dashboard_snapshot", [ids.outlet1]],
      ["report_timeseries", [today, today, ids.outlet1, "day"]],
      ["sales_breakdown", [today, today, ids.outlet1, "product", 10]],
      ["cash_flow_report", [today, today, ids.outlet1]],
      ["chicken_usage_report", [today, today, ids.outlet1]],
    ]) {
      await assert.rejects(report(ids.cashier1, fn, args), /owner atau admin/, fn)
    }
  })

  test("days are Asia/Jakarta days", async () => {
    // 00:30 Jakarta today is 17:30 UTC the previous day.
    await db.query(`update sales set sold_at = _jkt_start($1::date) + interval '30 minutes' where id = $2`, [
      today,
      f.s2.saleId,
    ])
    let r = await report(ids.owner, "financial_report", [today, today, ids.outlet1])
    assert.equal(n(r.gross_sales), 66000)
    // 23:30 Jakarta yesterday belongs to yesterday.
    await db.query(`update sales set sold_at = _jkt_start($1::date) - interval '30 minutes' where id = $2`, [
      today,
      f.s2.saleId,
    ])
    r = await report(ids.owner, "financial_report", [today, today, ids.outlet1])
    assert.equal(n(r.gross_sales), 44000)
    const y = await report(ids.owner, "financial_report", [yesterday, yesterday, ids.outlet1])
    assert.equal(n(y.gross_sales), 22000)

    const series = await report(ids.owner, "report_timeseries", [yesterday, today, ids.outlet1, "day"])
    assert.deepEqual(
      series.map((d) => [d.bucket, n(d.gross_sales)]),
      [
        [yesterday, 22000],
        [today, 44000],
      ]
    )
    // Totals of the series equal the period report.
    const both = await report(ids.owner, "financial_report", [yesterday, today, ids.outlet1])
    assert.equal(series.reduce((s, d) => s + n(d.operating_profit), 0), n(both.operating_profit))

    await db.query(`update sales set sold_at = now() where id = $1`, [f.s2.saleId])
  })

  test("range validation", async () => {
    await assert.rejects(report(ids.owner, "financial_report", [today, yesterday, null]), /sebelum tanggal awal/)
    await assert.rejects(report(ids.owner, "report_timeseries", ["2020-01-01", today, null, "day"]), /terlalu panjang/)
    await assert.rejects(report(ids.owner, "report_timeseries", [today, today, null, "hour"]), /Granularitas/)
    const weeks = await report(ids.owner, "report_timeseries", ["2026-12-01", "2026-12-16", null, "week"])
    assert.deepEqual(
      weeks.map((w) => w.bucket),
      ["2026-11-30", "2026-12-07", "2026-12-14"],
      "weeks start on Monday"
    )
    const years = await report(ids.owner, "report_timeseries", ["2025-06-01", "2026-12-16", null, "year"])
    assert.deepEqual(years.map((y) => y.bucket), ["2025-01-01", "2026-01-01"])
  })
})

describe("sales breakdown", () => {
  test("by product reconciles with the financial report", async () => {
    const rows = await report(ids.owner, "sales_breakdown", [today, today, ids.outlet1, "product", 10])
    assert.equal(rows.length, 1)
    const p = rows[0]
    assert.equal(n(p.quantity), 2, "3 sold - 1 refunded")
    assert.equal(p.transactions, 2)
    assert.equal(n(p.gross_sales), 66000)
    assert.equal(n(p.discounts), 4000)
    assert.equal(n(p.returns), 20000)
    assert.equal(n(p.net_sales), 42000)
    const fin = await report(ids.owner, "financial_report", [today, today, ids.outlet1])
    assert.ok(Math.abs(n(p.cogs) - n(fin.cogs)) < 1, `cogs ${p.cogs} vs ${fin.cogs}`)
  })

  test("by payment method, outlet and cashier", async () => {
    const methods = await report(ids.owner, "sales_breakdown", [today, today, ids.outlet1, "payment_method", 10])
    const byKey = Object.fromEntries(methods.map((m) => [m.key, m]))
    assert.equal(n(byKey.cash.gross_sales), 40000)
    assert.equal(n(byKey.cash.returns), 20000)
    assert.equal(n(byKey.qris.gross_sales), 22000)
    assert.equal(byKey.cash.cogs, null)

    const outlets = await report(ids.owner, "sales_breakdown", [today, today, null, "outlet", 10])
    assert.equal(outlets.length, 2)
    assert.equal(outlets[0].key, ids.outlet1, "sorted by net sales")
    const adminOutlets = await report(ids.admin, "sales_breakdown", [today, today, null, "outlet", 10])
    assert.equal(adminOutlets.length, 1)

    const cashiers = await report(ids.owner, "sales_breakdown", [today, today, ids.outlet1, "cashier", 10])
    assert.equal(cashiers.length, 1)
    assert.ok(cashiers[0].label.length > 0)
    await assert.rejects(report(ids.owner, "sales_breakdown", [today, today, null, "colour", 10]), /tidak dikenal/)
  })
})

describe("cash flow", () => {
  test("uses actual payments, refunds, purchases and expenses", async () => {
    const r = await report(ids.owner, "cash_flow_report", [today, today, ids.outlet1])
    const sum = (direction, source, method) =>
      r.rows
        .filter((x) => x.direction === direction && (!source || x.source === source) && (!method || x.method === method))
        .reduce((s, x) => s + n(x.amount), 0)
    assert.equal(sum("in", "sales", "cash"), 40000 + 22000 + 22000, "payments of later-voided sales were received")
    assert.equal(sum("in", "sales", "qris"), 22000)
    assert.equal(sum("out", "refunds"), 20000 + 22000 + 22000)
    assert.equal(sum("out", "expenses"), 50000, "voided expense excluded")
    assert.equal(n(r.cash_in), 106000)
    assert.equal(n(r.cash_out), 114000)
    assert.equal(n(r.net_cash_flow), -8000)
  })
})

describe("dashboard", () => {
  test("summary cards", async () => {
    const r = await report(ids.owner, "dashboard_summary", [today, today, ids.outlet1])
    assert.equal(n(r.sales_today), 42000)
    assert.equal(n(r.sales_this_month), 42000)
    assert.equal(n(r.average_transaction), 31000)
    assert.equal(n(r.purchases_total), 0)
  })

  test("snapshot widgets are scoped", async () => {
    await db.query(`update inventory_items set min_stock_threshold = 1000 where id = $1`, [ids.dada])
    const owner = await report(ids.owner, "dashboard_snapshot", [null])
    const admin = await report(ids.admin, "dashboard_snapshot", [null])
    const lowLocations = (x) => [...new Set(x.low_stock.map((l) => l.location))].sort()
    assert.deepEqual(lowLocations(owner), ["Lokasi Outlet 1", "Lokasi Outlet 2"])
    assert.deepEqual(lowLocations(admin), ["Lokasi Outlet 1"])
    assert.equal(owner.open_shifts.length, 2)
    assert.deepEqual(admin.open_shifts.map((x) => x.outlet), ["Outlet 1"])
    assert.ok(owner.recent_sales.some((x) => x.outlet === "Outlet 2"))
    assert.ok(admin.recent_sales.length > 0 && admin.recent_sales.every((x) => x.outlet === "Outlet 1"))
    const times = owner.recent_sales.map((x) => x.sold_at)
    assert.deepEqual(times, [...times].sort().reverse(), "newest first")
    assert.ok(owner.chicken_stock.some((c) => c.type === "chicken_part" && c.location === "Lokasi Outlet 2"))
    assert.ok(admin.chicken_stock.every((c) => c.location !== "Lokasi Outlet 2"))
    await db.query(`update inventory_items set min_stock_threshold = 0 where id = $1`, [ids.dada])
  })

  test("chicken usage", async () => {
    const rows = await report(ids.owner, "chicken_usage_report", [today, today, ids.outlet1])
    const dada = rows.find((r) => r.item_id === ids.dada)
    // Sold: S1 2 + S2 1 + S3 1 + S4 1 = 5; returned: S1 1, S3 1 restocked.
    assert.equal(n(dada.sold), 3)
    assert.equal(n(dada.wasted), 2)
  })
})
