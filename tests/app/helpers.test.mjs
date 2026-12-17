// Unit tests for app-side helpers: Jakarta day handling, formatting,
// error messages shown to operators, audit diffs, the cart store and form
// validation schemas (the client half of the rules the database enforces).

import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { dayRangeToInstants, isIsoDay, jakartaDay, parseDayRange, rangeLength } from "@/lib/utils/date-range"
import { formatCurrency, formatQuantity } from "@/lib/utils/format"
import { toUserMessage } from "@/lib/utils/errors"
import { auditChanges } from "@/features/settings/audit"
import { cartTotals, usePosCart } from "@/stores/pos-cart-store"
import { checkoutSchema } from "@/lib/validations/pos"
import { appSettingsSchema, createUserSchema, updateUserSchema } from "@/lib/validations/settings"
import { stockTransferSchema } from "@/lib/validations/stock-transfer"
import { otherPurchaseSchema } from "@/lib/validations/other-purchase"
import { profitAndLossTable } from "@/features/reports/build"

const NBSP = / /g

describe("Jakarta calendar days", () => {
  test("a UTC instant after 17:00 is already the next day in Jakarta", () => {
    assert.equal(jakartaDay(0, new Date("2026-12-16T16:59:59Z")), "2026-12-16")
    assert.equal(jakartaDay(0, new Date("2026-12-16T17:00:00Z")), "2026-12-17")
    assert.equal(jakartaDay(-1, new Date("2026-12-16T17:00:00Z")), "2026-12-16")
  })

  test("an inclusive day range becomes [00:00 WIB, next day 00:00 WIB)", () => {
    assert.deepEqual(dayRangeToInstants({ from: "2026-12-01", to: "2026-12-31" }), {
      start: "2026-11-30T17:00:00.000Z",
      end: "2026-12-31T17:00:00.000Z",
    })
  })

  test("query parameters are validated and ordered", () => {
    assert.deepEqual(parseDayRange("2026-12-10", "2026-12-01"), { from: "2026-12-01", to: "2026-12-10" })
    assert.deepEqual(parseDayRange("2026-12-05"), { from: "2026-12-05", to: "2026-12-05" })
    assert.equal(isIsoDay("2026-13-40"), false)
    assert.equal(isIsoDay("17-12-2026"), false)
    assert.equal(isIsoDay("2026-12-17"), true)
    assert.equal(rangeLength({ from: "2026-12-01", to: "2026-12-31" }), 31)
    assert.equal(rangeLength({ from: "2028-02-01", to: "2028-02-29" }), 29)
  })
})

describe("formatting", () => {
  test("rupiah without decimals, Indonesian separators", () => {
    assert.equal(formatCurrency(1234567).replace(NBSP, " "), "Rp 1.234.567")
    assert.equal(formatCurrency("22000").replace(NBSP, " "), "Rp 22.000")
    assert.equal(formatCurrency(null), "-")
    assert.equal(formatCurrency("abc"), "-")
    assert.equal(formatQuantity(1.5, "kg"), "1,5 kg")
    assert.equal(formatQuantity(0.1234), "0,123")
  })
})

describe("operator error messages", () => {
  test("business-rule messages pass through, internals do not", () => {
    assert.equal(toUserMessage({ code: "P0001", message: "Stok Dada tidak mencukupi" }), "Stok Dada tidak mencukupi")
    assert.equal(toUserMessage({ code: "42501", message: "Anda tidak memiliki akses" }), "Anda tidak memiliki akses")
    assert.equal(toUserMessage({ code: "23505", message: 'duplicate key value violates unique constraint "sales_pkey"' }), "Data yang sama sudah ada.")
    const leaked = toUserMessage({ code: "42P01", message: 'relation "secret_table" does not exist' })
    assert.doesNotMatch(leaked, /secret_table/)
    assert.equal(toUserMessage(null, "Gagal"), "Gagal")
  })
})

describe("audit log diff", () => {
  test("shows only changed fields and ignores timestamps", () => {
    assert.deepEqual(
      auditChanges({ name: "Outlet 1", phone: "1", updated_at: "a" }, { name: "Outlet Satu", phone: "1", updated_at: "b" }),
      [{ field: "name", from: "Outlet 1", to: "Outlet Satu" }]
    )
  })

  test("settings changes are stored as { key: { before, after } }", () => {
    assert.deepEqual(auditChanges(null, { "pos.tax_percent": { before: 0, after: 11 } }), [
      { field: "pos.tax_percent", from: "0", to: "11" },
    ])
  })
})

describe("POS cart store", () => {
  const product = { productId: randomUUID(), variantId: null, name: "Paket Dada", unitPrice: 22000 }

  test("adding the same product twice increases quantity; zero removes the line", () => {
    const cart = usePosCart.getState()
    cart.bindOutlet(randomUUID())
    cart.add(product)
    cart.add(product)
    let { lines } = usePosCart.getState()
    assert.equal(lines.length, 1)
    assert.equal(lines[0].quantity, 2)
    usePosCart.getState().setQuantity(lines[0].key, 0)
    assert.equal(usePosCart.getState().lines.length, 0)
  })

  test("a new idempotency key only after the order is completed or the outlet changes", () => {
    const outlet = randomUUID()
    usePosCart.getState().bindOutlet(outlet)
    const key = usePosCart.getState().checkoutKey
    usePosCart.getState().add(product)
    usePosCart.getState().setDiscount(1000)
    usePosCart.getState().bindOutlet(outlet)
    assert.equal(usePosCart.getState().checkoutKey, key, "same outlet keeps the order and its key")
    assert.equal(usePosCart.getState().lines.length, 1)

    usePosCart.getState().clear()
    assert.notEqual(usePosCart.getState().checkoutKey, key)
    assert.equal(usePosCart.getState().lines.length, 0)
    assert.equal(usePosCart.getState().discount, 0)

    const key2 = usePosCart.getState().checkoutKey
    usePosCart.getState().add(product)
    usePosCart.getState().bindOutlet(randomUUID())
    assert.notEqual(usePosCart.getState().checkoutKey, key2, "switching outlet starts a new order")
    assert.equal(usePosCart.getState().lines.length, 0)
  })

  test("discount input is rounded to whole rupiah and never negative; table number only for dine-in", () => {
    const cart = usePosCart.getState()
    cart.setDiscount(1500.6)
    assert.equal(usePosCart.getState().discount, 1501)
    cart.setDiscount(-5)
    assert.equal(usePosCart.getState().discount, 0)
    cart.setOrderType("dine_in")
    cart.setTableNumber("7")
    cart.setOrderType("takeaway")
    assert.equal(usePosCart.getState().tableNumber, "")
  })

  test("discount larger than the subtotal is capped in the preview", () => {
    const t = cartTotals([{ key: "", productId: "", variantId: null, name: "", notes: "", unitPrice: 10000, quantity: 1 }], 50000)
    assert.equal(t.discount, 10000)
    assert.equal(t.grandTotal, 0)
  })
})

describe("form validation", () => {
  const checkout = (overrides) => ({
    outlet_id: randomUUID(),
    shift_id: null,
    idempotency_key: randomUUID(),
    order_type: "dine_in",
    table_number: "",
    order_notes: "",
    discount: 0,
    payment_type: "cash",
    payment_reference: "",
    amount: 22000,
    cash_received: 22000,
    items: [{ product_id: randomUUID(), variant_id: null, quantity: 1, notes: "" }],
    ...overrides,
  })

  test("checkout: cash must cover the total; non-cash needs no cash amount", () => {
    assert.equal(checkoutSchema.safeParse(checkout()).success, true)
    const short = checkoutSchema.safeParse(checkout({ cash_received: 20000 }))
    assert.equal(short.success, false)
    assert.match(short.error.issues[0].message, /kurang dari total/)
    assert.equal(checkoutSchema.safeParse(checkout({ payment_type: "qris", cash_received: null })).success, true)
    assert.equal(checkoutSchema.safeParse(checkout({ items: [] })).success, false)
    assert.equal(checkoutSchema.safeParse(checkout({ discount: 100.5 })).success, false)
  })

  test("users: cashiers need an outlet; passwords at least 8 characters", () => {
    const base = { full_name: "Kasir Baru", phone: "", role: "cashier", outlet_ids: [], email: "KASIR@contoh.id", password: "rahasia123" }
    assert.equal(createUserSchema.safeParse(base).success, false)
    const ok = createUserSchema.safeParse({ ...base, outlet_ids: [randomUUID()] })
    assert.equal(ok.success, true)
    assert.equal(ok.data.email, "kasir@contoh.id")
    assert.equal(createUserSchema.safeParse({ ...base, outlet_ids: [randomUUID()], password: "pendek" }).success, false)
    assert.equal(updateUserSchema.safeParse({ ...base, id: randomUUID(), is_active: true, role: "admin" }).success, true)
  })

  test("settings: same ranges and precision as update_app_settings", () => {
    const base = {
      "business.name": "Ayam Penyet",
      "pos.require_open_shift": true,
      "pos.max_held_orders": 30,
      "pos.service_charge_percent": 5,
      "pos.tax_percent": 11,
      "pos.cashier_max_discount_percent": 100,
    }
    assert.equal(appSettingsSchema.safeParse(base).success, true)
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.service_charge_percent": 21 }).success, false)
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.tax_percent": 16 }).success, false)
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.max_held_orders": 2.5 }).success, false)
    // The database accepts at most 2 decimals; the form must refuse more.
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.tax_percent": 11.125 }).success, false)
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.tax_percent": 11.25 }).success, true)
    assert.equal(appSettingsSchema.safeParse({ ...base, "pos.service_charge_percent": 7.77 }).success, true)
  })

  test("stock transfer: different locations, no repeated item", () => {
    const item = randomUUID()
    const loc = randomUUID()
    const base = { transfer_date: "2026-12-17", source_location_id: loc, destination_location_id: randomUUID(), items: [{ inventory_item_id: item, quantity: 2 }], notes: "", dispatch: true }
    assert.equal(stockTransferSchema.safeParse(base).success, true)
    assert.equal(stockTransferSchema.safeParse({ ...base, destination_location_id: loc }).success, false)
    assert.equal(stockTransferSchema.safeParse({ ...base, items: [...base.items, { inventory_item_id: item, quantity: 1 }] }).success, false)
  })

  test("purchase: line discount and payment cannot exceed what is owed", () => {
    const base = {
      invoice_number: "",
      purchase_date: "2026-12-17",
      supplier_id: randomUUID(),
      receiving_location_id: randomUUID(),
      items: [{ inventory_item_id: randomUUID(), quantity: 2, unit_id: randomUUID(), unit_price: 10000, discount: 0 }],
      additional_costs: 0,
      discount: 0,
      payment_method: "cash",
      paid_amount: 20000,
      payment_reference: "",
      notes: "",
    }
    assert.equal(otherPurchaseSchema.safeParse(base).success, true)
    assert.equal(otherPurchaseSchema.safeParse({ ...base, paid_amount: 20001 }).success, false)
    assert.equal(otherPurchaseSchema.safeParse({ ...base, items: [{ ...base.items[0], discount: 20001 }] }).success, false)
    assert.equal(otherPurchaseSchema.safeParse({ ...base, discount: 20001, paid_amount: 0 }).success, false)
  })
})

describe("profit and loss statement", () => {
  test("follows Net Sales = Gross − Discounts − Returns and Operating Profit = Gross Profit − Expenses − Losses", () => {
    const f = {
      gross_sales: 1000000, discounts: 50000, sales_returns: 20000, refund_count: 1, net_sales: 930000,
      cogs_sold: 400000, cogs_returned: 10000, cogs: 390000, gross_profit: 540000, operating_expenses: 200000,
      loss_waste: 15000, loss_stock_adjustment: 5000, loss_chicken_processing: 3000, loss_void_not_restocked: 2000,
      inventory_losses: 25000, operating_profit: 315000, tax: 0, service_charge: 0, transactions: 40,
    }
    const rows = Object.fromEntries(profitAndLossTable(f).rows.map((r) => [r.label, r.amount]))
    assert.equal(rows["Penjualan bersih"], 930000)
    assert.equal(rows["Laba kotor"], 540000)
    assert.equal(rows["Diskon"], -50000)
    // The printed lines must add up to the totals they lead to.
    const sumTo = (from, to) => {
      const list = profitAndLossTable(f).rows
      const i = list.findIndex((r) => r.label === from)
      const j = list.findIndex((r) => r.label === to)
      return list.slice(i, j).reduce((s, r) => s + r.amount, 0)
    }
    assert.equal(sumTo("Penjualan kotor", "Penjualan bersih"), 930000)
    assert.equal(sumTo("Penjualan bersih", "Laba kotor"), 540000)
    const last = profitAndLossTable(f).rows.at(-1)
    assert.equal(last.amount, 315000)
    assert.equal(sumTo("Laba kotor", last.label), 315000)
  })
})

import { parseIdNumber } from "@/lib/utils/parse-number"

describe("typed numbers", () => {
  test("Indonesian thousands and decimals, and plain decimals", () => {
    const cases = { "6.500": 6500, "1.250.000": 1250000, "1.250.000,50": 1250000.5, "13,5": 13.5, "13.5": 13.5,
      "0.125": 0.125, "0.500": 0.5, "25000": 25000, " 7 ": 7 }
    for (const [input, expected] of Object.entries(cases)) assert.equal(parseIdNumber(input), expected, input)
    assert.equal(parseIdNumber(""), null)
    assert.ok(Number.isNaN(parseIdNumber("abc")))
  })
})
