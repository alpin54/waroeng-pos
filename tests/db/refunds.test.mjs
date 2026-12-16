import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { balance, createDb, ids, openShift, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  for (const loc of [ids.loc1, ids.loc2]) {
    await openingBalance(db, ids.dada, loc, 100, 2000)
    await openingBalance(db, ids.beras, loc, 50000, 12)
  }
  await openShift(db, ids.cashier1, ids.outlet1, 100000)
  await openShift(db, ids.cashier2, ids.outlet2, 0)
})

after(async () => {
  await db?.close()
})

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
  const { rows } = await db.query(`select id from sale_items where sale_id = $1`, [r.sale_id])
  return { saleId: r.sale_id, itemId: rows[0].id, total }
}

const request = (user, payload) => rpc(db, user, `select request_sale_refund($1) as r`, [payload]).then((x) => x.r)
const approve = (user, id) => rpc(db, user, `select approve_sale_refund($1) as r`, [id]).then((x) => x.r)
const reject = (user, id, why) => rpc(db, user, `select reject_sale_refund($1, $2) as r`, [id, why]).then((x) => x.r)
const saleStatus = async (id) => (await db.query(`select status from sales where id = $1`, [id])).rows[0].status
const cashOut = async (refundId) =>
  (await db.query(`select count(*)::int as n from cash_movements where source_type = 'sale_refund' and source_id = $1`, [refundId]))
    .rows[0].n

describe("refund requests and approval", () => {
  test("a cashier request reserves quantity but changes nothing until approved", async () => {
    const sale = await sell({ qty: 2 })
    const before = await balance(db, ids.dada, ids.loc1)

    const req = await request(ids.cashier1, {
      sale_id: sale.saleId,
      reason: "Pelanggan komplain",
      items: [{ sale_item_id: sale.itemId, quantity: 1, refund_amount: 999999 }],
    })
    assert.equal(req.status, "pending")
    assert.equal(Number(req.total_refund_amount), 22000, "amount is computed by the server")
    assert.equal(await saleStatus(sale.saleId), "completed")
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, before.qty)

    // Only 1 left to refund while the first request is pending.
    await assert.rejects(
      request(ids.cashier1, {
        sale_id: sale.saleId,
        reason: "Lagi",
        items: [{ sale_item_id: sale.itemId, quantity: 2 }],
      }),
      /melebihi sisa/
    )

    await assert.rejects(approve(ids.cashier1, req.refund_id), /owner atau admin/)

    const ok = await approve(ids.admin, req.refund_id)
    assert.equal(ok.status, "approved")
    assert.equal(await saleStatus(sale.saleId), "partially_refunded")
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, before.qty + 1)
    assert.equal(await cashOut(req.refund_id), 1)

    await assert.rejects(approve(ids.admin, req.refund_id), /sudah diproses/)
  })

  test("rejection frees the reserved quantity", async () => {
    const sale = await sell()
    const req = await request(ids.cashier1, {
      sale_id: sale.saleId,
      reason: "Salah input",
      items: [{ sale_item_id: sale.itemId, quantity: 1 }],
    })
    await assert.rejects(reject(ids.admin, req.refund_id, ""), /Alasan penolakan/)
    await reject(ids.admin, req.refund_id, "Pesanan sudah disajikan")
    await assert.rejects(approve(ids.admin, req.refund_id), /sudah diproses/)

    const again = await request(ids.cashier1, {
      sale_id: sale.saleId,
      reason: "Salah input",
      items: [{ sale_item_id: sale.itemId, quantity: 1 }],
    })
    assert.equal(again.status, "pending")
  })

  test("admins cannot approve refunds for outlets they are not assigned to", async () => {
    const sale = await sell({ cashier: ids.cashier2, outlet: ids.outlet2 })
    const req = await request(ids.cashier2, {
      sale_id: sale.saleId,
      reason: "Komplain",
      items: [{ sale_item_id: sale.itemId, quantity: 1 }],
    })
    await assert.rejects(approve(ids.admin, req.refund_id), /bukan outlet Anda/)
    await assert.rejects(
      request(ids.cashier1, { sale_id: sale.saleId, reason: "x x x", items: [{ sale_item_id: sale.itemId, quantity: 1 }] }),
      /bukan outlet Anda/
    )
    const ok = await approve(ids.owner, req.refund_id)
    assert.equal(Number(ok.total_refund_amount), 25000)
  })

  test("non-cash refunds do not take cash out of the drawer", async () => {
    const sale = await sell({ method: "qris" })
    await assert.rejects(
      request(ids.cashier1, {
        sale_id: sale.saleId,
        reason: "Komplain",
        refund_method: "cash",
        items: [{ sale_item_id: sale.itemId, quantity: 1 }],
      }),
      /salah satu metode pembayaran/
    )
    const req = await request(ids.cashier1, {
      sale_id: sale.saleId,
      reason: "Komplain",
      items: [{ sale_item_id: sale.itemId, quantity: 1 }],
    })
    await approve(ids.admin, req.refund_id)
    const { rows } = await db.query(`select refund_method, paid_from_shift_id from sale_refunds where id = $1`, [req.refund_id])
    assert.deepEqual(rows[0], { refund_method: "qris", paid_from_shift_id: null })
    assert.equal(await cashOut(req.refund_id), 0)
    assert.equal(await saleStatus(sale.saleId), "refunded")
  })

  test("refunds of a discounted sale add up exactly to what was paid", async () => {
    // 3 x 22000 - 1000 = 65000; each third is 21666.67 before rounding fix.
    const sale = await sell({ qty: 3, discount: 1000 })
    const amounts = []
    for (let i = 0; i < 3; i++) {
      const r = await rpc(db, ids.admin, `select process_sale_refund($1) as r`, [
        { sale_id: sale.saleId, reason: "Komplain", items: [{ sale_item_id: sale.itemId, quantity: 1 }] },
      ]).then((x) => x.r)
      amounts.push(Number(r.total_refund_amount))
    }
    assert.deepEqual(amounts, [21666.67, 21666.67, 21666.66])
    assert.equal(await saleStatus(sale.saleId), "refunded")
    await assert.rejects(
      request(ids.cashier1, { sale_id: sale.saleId, reason: "Lagi", items: [{ sale_item_id: sale.itemId, quantity: 1 }] }),
      /direfund penuh/
    )
  })

  test("a void cancels the whole sale and restocks everything", async () => {
    const sale = await sell({ qty: 2 })
    const before = await balance(db, ids.dada, ids.loc1)
    const key = randomUUID()
    const req = await request(ids.cashier1, { sale_id: sale.saleId, kind: "void", reason: "Salah input kasir", idempotency_key: key })
    assert.match(req.refund_number, /^VOID-/)
    assert.equal(Number(req.total_refund_amount), 44000)

    const replay = await request(ids.cashier1, { sale_id: sale.saleId, kind: "void", reason: "Salah input kasir", idempotency_key: key })
    assert.equal(replay.refund_id, req.refund_id)
    assert.equal(replay.idempotent_replay, true)

    await approve(ids.admin, req.refund_id)
    assert.equal(await saleStatus(sale.saleId), "void")
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, before.qty + 2)
  })

  test("a sale with an earlier refund cannot be voided", async () => {
    const sale = await sell({ qty: 2 })
    await rpc(db, ids.admin, `select process_sale_refund($1)`, [
      { sale_id: sale.saleId, reason: "Komplain", items: [{ sale_item_id: sale.itemId, quantity: 1 }] },
    ])
    await assert.rejects(
      request(ids.cashier1, { sale_id: sale.saleId, kind: "void", reason: "Batal" }),
      /tidak dapat di-void/
    )
  })

  test("refunds cannot be written directly through the API", async () => {
    const sale = await sell()
    await assert.rejects(
      rpc(db, ids.cashier1, `insert into sale_refunds (sale_id, refund_number, reason, total_refund_amount, requested_by, refund_method)
        values ($1, 'X', 'x', 1, $2, 'cash')`, [sale.saleId, ids.cashier1]),
      /permission denied/
    )
    await assert.rejects(
      rpc(db, ids.cashier1, `update sale_refunds set status = 'approved'`),
      /permission denied/
    )
  })

  test("history summary ignores pending refunds and does not double-count voids", async () => {
    const { r } = await rpc(db, ids.admin, `select sales_history_summary($1, $2, $3) as r`, [
      "2000-01-01T00:00:00+07:00",
      "2100-01-01T00:00:00+07:00",
      ids.outlet1,
    ])
    const { rows } = await db.query(
      `select
         coalesce(sum(grand_total) filter (where status <> 'void'), 0)::float8 as gross,
         (select coalesce(sum(r.total_refund_amount), 0)::float8 from sale_refunds r join sales s on s.id = r.sale_id
           where s.outlet_id = $1 and r.status = 'approved' and s.status <> 'void') as refunds
       from sales where outlet_id = $1`,
      [ids.outlet1]
    )
    assert.equal(Number(r.gross_sales), rows[0].gross)
    assert.equal(Number(r.refunds), rows[0].refunds)
    assert.equal(r.voided, 1)
    assert.ok(r.pending_refunds >= 1)
  })
})
