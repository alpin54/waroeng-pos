import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 50, 2000)
    await openingBalance(db, ids.beras, loc, 10000, 12)
  }
})

after(async () => {
  await db?.close()
})

function sale(outlet, payment, extra = {}) {
  const amount = outlet === ids.outlet2 ? 25000 : 22000
  return {
    outlet_id: outlet,
    order_type: "dine_in",
    idempotency_key: randomUUID(),
    items: [{ product_id: ids.paketDada, quantity: 1 }],
    payments: [{ payment_method: payment, amount }],
    cash_received: payment === "cash" ? amount : null,
    ...extra,
  }
}

const checkout = (user, body) => rpc(db, user, `select checkout_sale($1) as r`, [body]).then((row) => row.r)
const close = (user, shiftId, cash, notes = null) =>
  rpc(db, user, `select close_cashier_shift($1, $2, $3) as r`, [shiftId, cash, notes]).then((row) => row.r)
const summary = (user, shiftId) =>
  rpc(db, user, `select cashier_shift_summary($1) as r`, [shiftId]).then((row) => row.r)

describe("cashier shifts", () => {
  let shift1
  let cashSaleBody

  test("checkout requires an open shift", async () => {
    await assert.rejects(checkout(ids.cashier1, sale(ids.outlet1, "cash")), /Buka shift kasir/)
  })

  test("a shift can only be opened at an assigned outlet, once at a time", async () => {
    await assert.rejects(openShift(db, ids.cashier1, ids.outlet2, 100000), /tidak memiliki akses/)
    await assert.rejects(openShift(db, ids.cashier1, ids.outlet1, -1), /tidak boleh negatif/)
    shift1 = await openShift(db, ids.cashier1, ids.outlet1, 100000)
    await assert.rejects(openShift(db, ids.cashier1, ids.outlet1, 0), /belum ditutup/)
  })

  test("checkout attaches the caller's open shift automatically", async () => {
    cashSaleBody = sale(ids.outlet1, "cash")
    const cashSale = await checkout(ids.cashier1, cashSaleBody)
    await checkout(ids.cashier1, sale(ids.outlet1, "cash"))
    await checkout(ids.cashier1, sale(ids.outlet1, "qris"))

    const { rows } = await db.query(`select shift_id from sales where id = $1`, [cashSale.sale_id])
    assert.equal(rows[0].shift_id, shift1)

    // Refund one cash sale (cash out of this shift's drawer).
    const { rows: items } = await db.query(`select id from sale_items where sale_id = $1`, [cashSale.sale_id])
    // Cashier requests, admin approves: paid from the cashier's open shift.
    const { r: request } = await rpc(db, ids.cashier1, `select request_sale_refund($1) as r`, [
      {
        sale_id: cashSale.sale_id,
        reason: "Salah pesanan",
        items: [{ sale_item_id: items[0].id, quantity: 1, restock: true }],
      },
    ])
    await rpc(db, ids.admin, `select approve_sale_refund($1)`, [request.refund_id])
  })

  test("cashiers count blind; managers see the expected drawer", async () => {
    const mine = await summary(ids.cashier1, shift1)
    assert.equal(mine.transactions, 3)
    assert.equal(Number(mine.gross_sales), 66000)
    assert.equal(mine.expected_cash, undefined)

    const admin = await summary(ids.admin, shift1)
    // 100000 opening + 2 x 22000 cash - 22000 refund
    assert.equal(Number(admin.expected_cash), 122000)
    assert.equal(Number(admin.by_payment_method.qris), 22000)

    await assert.rejects(summary(ids.cashier2, shift1), /tidak memiliki akses/)
  })

  test("shifts cannot be written directly through the API", async () => {
    await asUser(db, ids.cashier1, async () => {
      await assert.rejects(db.query(`update cashier_shifts set expected_cash = 0 where id = $1`, [shift1]))
      await assert.rejects(
        db.query(`insert into cashier_shifts (outlet_id, cashier_id, opening_cash) values ($1, $2, 0)`, [ids.outlet1, ids.cashier1])
      )
    })
  })

  test("other cashiers and admins of other outlets cannot close the shift", async () => {
    await assert.rejects(close(ids.cashier2, shift1, 122000), /tidak dapat menutup/)
    const shift2 = await openShift(db, ids.cashier2, ids.outlet2, 0)
    await assert.rejects(close(ids.admin, shift2, 0), /tidak dapat menutup/)
    // Owner may close any outlet's shift.
    const r = await close(ids.owner, shift2, 0)
    assert.equal(Number(r.cash_difference), 0)
  })

  test("a cash difference requires a note, and the reconciliation is stored", async () => {
    await assert.rejects(close(ids.cashier1, shift1, 120000), /Isi catatan/)

    const r = await close(ids.cashier1, shift1, 120000, "Kurang kembalian")
    assert.equal(Number(r.expected_cash), 122000)
    assert.equal(Number(r.cash_difference), -2000)

    const { rows } = await db.query(
      `select status, expected_cash::float8 as expected, closing_cash::float8 as closing,
              cash_difference::float8 as diff, closed_by, closing_notes
       from cashier_shifts where id = $1`,
      [shift1]
    )
    assert.deepEqual(rows[0], {
      status: "closed",
      expected: 122000,
      closing: 120000,
      diff: -2000,
      closed_by: ids.cashier1,
      closing_notes: "Kurang kembalian",
    })
    await assert.rejects(close(ids.cashier1, shift1, 120000, "lagi"), /sudah ditutup/)

    // Closed shift: the cashier now sees the stored figures.
    const mine = await summary(ids.cashier1, shift1)
    assert.equal(Number(mine.expected_cash), 122000)
  })

  test("after closing, new sales are rejected but idempotent replays still return", async () => {
    await assert.rejects(checkout(ids.cashier1, sale(ids.outlet1, "cash")), /Buka shift kasir/)
    await assert.rejects(
      checkout(ids.cashier1, sale(ids.outlet1, "cash", { shift_id: shift1 })),
      /sudah ditutup/
    )
    const replay = await checkout(ids.cashier1, cashSaleBody)
    assert.equal(replay.idempotent_replay, true)

    const next = await openShift(db, ids.cashier1, ids.outlet1, 50000)
    assert.notEqual(next, shift1)
  })

  test("the shift requirement can be turned off in settings", async () => {
    await db.query(`update app_settings set value = 'false' where key = 'pos.require_open_shift'`)
    try {
      const r = await checkout(ids.cashier2, sale(ids.outlet2, "cash"))
      const { rows } = await db.query(`select shift_id from sales where id = $1`, [r.sale_id])
      assert.equal(rows[0].shift_id, null)
    } finally {
      await db.query(`update app_settings set value = 'true' where key = 'pos.require_open_shift'`)
    }
  })
})
