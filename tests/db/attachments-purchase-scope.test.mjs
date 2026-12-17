import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, rpc } from "./harness.mjs"

let db
const p = {}

before(async () => {
  db = await createDb()
  const purchase = async (user, location) =>
    (
      await rpc(db, user, `select record_other_purchase($1) as r`, [
        {
          supplier_id: ids.supplier,
          receiving_location_id: location,
          paid_amount: 1000,
          payment_method: "cash",
          items: [{ inventory_item_id: ids.beras, quantity: 1, unit_id: ids.unitKg, unit_price: 12000 }],
        },
      ])
    ).r.purchase_id
  p.outlet1 = await purchase(ids.admin, ids.loc1)
  p.outlet2 = await purchase(ids.owner, ids.loc2)
  p.warehouse = await purchase(ids.owner, ids.locWh)
  const cat = (await db.query(`select id from expense_categories order by sort_order limit 1`)).rows[0].id
  const expense = async (user, outlet) =>
    (
      await rpc(db, user, `select create_expense($1) as r`, [
        {
          idempotency_key: randomUUID(), outlet_id: outlet, category_id: cat, amount: 50000, payment_method: "cash",
          description: "Listrik", expense_date: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" }),
        },
      ])
    ).r.expense_id
  p.expense1 = await expense(ids.admin, ids.outlet1)
  p.expense2 = await expense(ids.owner, ids.outlet2)
})

after(async () => {
  await db?.close()
})

const attach = (user, entity, id, path) =>
  rpc(db, user, `select set_document_attachment($1, $2, $3) as r`, [entity, id, path]).then((x) => x.r)
const file = (entity, id, ext = "pdf") => `${entity}/${id}/${randomUUID()}.${ext}`

describe("set_document_attachment", () => {
  test("links a file under the record's own folder and audits the change", async () => {
    const first = file("purchase", p.outlet1)
    await attach(ids.admin, "purchase", p.outlet1, first)
    const second = file("purchase", p.outlet1, "jpg")
    const r = await attach(ids.admin, "purchase", p.outlet1, second)
    assert.equal(r.previous, first)
    const { rows } = await db.query(`select attachment_url from purchases where id = $1`, [p.outlet1])
    assert.equal(rows[0].attachment_url, second)
    const audit = await db.query(
      `select action, before_data->>'attachment' as before, after_data->>'attachment' as after
       from audit_logs where entity_id = $1 and action like 'purchase.attachment%' order by created_at`,
      [p.outlet1]
    )
    assert.deepEqual(audit.rows.map((a) => a.after), [first, second])
    assert.equal(audit.rows[1].before, first, "the replaced file stays named in the audit log")

    await attach(ids.admin, "purchase", p.outlet1, null)
    const { rows: cleared } = await db.query(`select attachment_url from purchases where id = $1`, [p.outlet1])
    assert.equal(cleared[0].attachment_url, null)
  })

  test("refuses paths outside the record's folder or with other file types", async () => {
    for (const bad of [
      file("purchase", p.outlet2),
      file("expense", p.outlet1),
      `purchase/${p.outlet1}/../../expense/x.pdf`,
      `purchase/${p.outlet1}/${randomUUID()}.html`,
      `purchase/${p.outlet1}/${randomUUID()}.pdf/x`,
      "https://example.com/x.pdf",
    ]) {
      await assert.rejects(attach(ids.owner, "purchase", p.outlet1, bad), /tidak valid/, bad)
    }
    await assert.rejects(attach(ids.owner, "sale", p.outlet1, null), /tidak dikenal/)
  })

  test("admins only for their own outlets (and central); cashiers never", async () => {
    await assert.rejects(attach(ids.admin, "purchase", p.outlet2, file("purchase", p.outlet2)), /tidak ditemukan/)
    await attach(ids.admin, "purchase", p.warehouse, file("purchase", p.warehouse))
    await assert.rejects(attach(ids.admin, "expense", p.expense2, file("expense", p.expense2)), /akses ke outlet/)
    await attach(ids.admin, "expense", p.expense1, file("expense", p.expense1, "png"))
    await assert.rejects(attach(ids.cashier1, "purchase", p.outlet1, file("purchase", p.outlet1)), /owner atau admin/)
    await attach(ids.owner, "expense", p.expense2, file("expense", p.expense2, "webp"))
  })
})

describe("purchase reads are scoped like inventory", () => {
  const count = (user, sql, params) => rpc(db, user, sql, params).then((r) => r.n)

  test("admin sees purchases, lines and payments of assigned outlets and central only", async () => {
    const visible = await rpc(db, ids.admin, `select array_agg(id order by id) as ids from purchases`)
    assert.deepEqual(visible.ids.sort(), [p.outlet1, p.warehouse].sort())
    assert.equal(await count(ids.admin, `select count(*)::int as n from purchase_items where purchase_id = $1`, [p.outlet2]), 0)
    assert.equal(await count(ids.admin, `select count(*)::int as n from purchase_payments where purchase_id = $1`, [p.outlet2]), 0)
    assert.equal(await count(ids.admin, `select count(*)::int as n from purchase_items where purchase_id = $1`, [p.outlet1]), 1)
  })

  test("owner sees everything; cashiers see nothing", async () => {
    assert.equal(await count(ids.owner, `select count(*)::int as n from purchases`), 3)
    assert.equal(await count(ids.cashier1, `select count(*)::int as n from purchases`), 0)
    assert.equal(await count(ids.cashier1, `select count(*)::int as n from purchase_items`), 0)
  })
})
