import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, rpc } from "./harness.mjs"

let db
let listrik
let gaji

before(async () => {
  db = await createDb()
  const { rows } = await db.query(`select id, name from expense_categories`)
  listrik = rows.find((r) => r.name === "Listrik").id
  gaji = rows.find((r) => r.name === "Gaji Karyawan").id
})

after(async () => {
  await db?.close()
})

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())

function expense(extra = {}) {
  return {
    idempotency_key: randomUUID(),
    expense_date: today(),
    outlet_id: ids.outlet1,
    category_id: listrik,
    description: "Token listrik",
    amount: 150000,
    payment_method: "cash",
    reference_number: "PLN-1",
    notes: "",
    ...extra,
  }
}

const create = (user, body) => rpc(db, user, `select create_expense($1) as r`, [body]).then((row) => row.r)
const voidIt = (user, id, reason) => rpc(db, user, `select void_expense($1, $2)`, [id, reason])
const update = (user, id, body) => rpc(db, user, `select update_expense_details($1, $2)`, [id, body])
const summary = (user, start, end, outlet = null, centralOnly = false) =>
  rpc(db, user, `select expense_summary($1, $2, $3, $4) as r`, [start, end, outlet, centralOnly]).then((row) => row.r)

async function cashRows(id) {
  const { rows } = await db.query(
    `select direction, amount::float8 as amount, source_type from cash_movements where source_id = $1 order by occurred_at`,
    [id]
  )
  return rows
}

describe("expenses", () => {
  test("default categories from the specification exist", async () => {
    const { rows } = await db.query(`select count(*)::int as n from expense_categories where is_active`)
    assert.equal(rows[0].n, 11)
  })

  test("owner/admin record expenses; cash expenses hit the cash ledger; idempotent", async () => {
    const body = expense()
    const first = await create(ids.admin, body)
    assert.equal(first.replayed, false)
    const again = await create(ids.admin, body)
    assert.equal(again.replayed, true)
    assert.equal(again.expense_id, first.expense_id)
    assert.deepEqual(await cashRows(first.expense_id), [{ direction: "out", amount: 150000, source_type: "expense" }])

    const transfer = await create(ids.owner, expense({ payment_method: "bank_transfer", outlet_id: null }))
    assert.deepEqual(await cashRows(transfer.expense_id), [], "non-cash expenses do not touch the cash drawer ledger")

    const { rows } = await db.query(`select count(*)::int as n from audit_logs where action = 'expense.create'`)
    assert.equal(rows[0].n, 2)
  })

  test("cashiers cannot record or read expenses", async () => {
    await assert.rejects(create(ids.cashier1, expense()), /owner atau admin/)
    const visible = await asUser(db, ids.cashier1, async () => (await db.query(`select id from expenses`)).rows)
    assert.equal(visible.length, 0)
    await assert.rejects(summary(ids.cashier1, today(), today()), /owner atau admin/)
  })

  test("admins are limited to central expenses and their own outlets", async () => {
    await assert.rejects(create(ids.admin, expense({ outlet_id: ids.outlet2 })), /tidak memiliki akses/)
    const other = await create(ids.owner, expense({ outlet_id: ids.outlet2, amount: 70000 }))
    const visible = await asUser(db, ids.admin, async () =>
      (await db.query(`select id from expenses where id = $1`, [other.expense_id])).rows
    )
    assert.equal(visible.length, 0)
    await assert.rejects(voidIt(ids.admin, other.expense_id, "salah input"), /tidak memiliki akses/)
    await assert.rejects(summary(ids.admin, today(), today(), ids.outlet2), /tidak memiliki akses/)
  })

  test("validation", async () => {
    await assert.rejects(create(ids.owner, expense({ amount: 0 })), /lebih dari 0/)
    await assert.rejects(create(ids.owner, expense({ description: "ab" })), /minimal 3/)
    await assert.rejects(create(ids.owner, expense({ expense_date: "2999-01-01" })), /masa depan/)
    await assert.rejects(create(ids.owner, expense({ category_id: randomUUID() })), /Kategori/)
    await assert.rejects(create(ids.owner, expense({ payment_method: "bitcoin" })), /tidak valid/)
    await db.query(`update expense_categories set is_active = false where id = $1`, [gaji])
    await assert.rejects(create(ids.owner, expense({ category_id: gaji })), /tidak aktif/)
    await db.query(`update expense_categories set is_active = true where id = $1`, [gaji])
  })

  test("only descriptive fields can be edited, with an audit trail", async () => {
    const { expense_id: id } = await create(ids.owner, expense({ amount: 20000 }))
    await update(ids.admin, id, { category_id: gaji, description: "Uang makan", reference_number: "", notes: "x" })
    const { rows } = await db.query(`select category_id, description, amount::float8 as amount, reference_number from expenses where id = $1`, [id])
    assert.equal(rows[0].category_id, gaji)
    assert.equal(rows[0].description, "Uang makan")
    assert.equal(rows[0].amount, 20000)
    assert.equal(rows[0].reference_number, null)
    const audit = await db.query(`select before_data, after_data from audit_logs where action = 'expense.update' and entity_id = $1`, [id])
    assert.equal(audit.rows[0].before_data.description, "Token listrik")
    assert.equal(audit.rows[0].after_data.description, "Uang makan")
  })

  test("void reverses the cash ledger, is final and excluded from totals", async () => {
    const { expense_id: id } = await create(ids.owner, expense({ amount: 99000, outlet_id: ids.outlet1 }))
    const before = await summary(ids.owner, today(), today(), ids.outlet1)

    await assert.rejects(voidIt(ids.owner, id, ""), /alasan/)
    await voidIt(ids.owner, id, "salah nominal")
    assert.deepEqual(
      (await cashRows(id)).map((r) => [r.direction, r.amount]),
      [
        ["out", 99000],
        ["in", 99000],
      ]
    )
    await assert.rejects(voidIt(ids.owner, id, "lagi"), /sudah dibatalkan/)
    await assert.rejects(
      update(ids.owner, id, { category_id: listrik, description: "abc" }),
      /tidak dapat diubah/
    )

    const after = await summary(ids.owner, today(), today(), ids.outlet1)
    assert.equal(Number(after.total), Number(before.total) - 99000)
    assert.equal(after.count, before.count - 1)
  })

  test("summary scopes: central only, per outlet, all visible", async () => {
    const all = await summary(ids.owner, today(), today())
    const central = await summary(ids.owner, today(), today(), null, true)
    const o1 = await summary(ids.owner, today(), today(), ids.outlet1)
    const o2 = await summary(ids.owner, today(), today(), ids.outlet2)
    assert.equal(Number(all.total), Number(central.total) + Number(o1.total) + Number(o2.total))
    assert.equal(Number(central.total), 150000)
    // Admin: central + outlet1 only.
    const adminAll = await summary(ids.admin, today(), today())
    assert.equal(Number(adminAll.total), Number(central.total) + Number(o1.total))
    assert.ok(all.by_category.length >= 1)
  })

  test("direct writes and deletes are denied", async () => {
    await assert.rejects(
      asUser(db, ids.owner, () =>
        db.query(
          `insert into expenses (expense_date, category_id, description, amount, payment_method, created_by)
           values (current_date, $1, 'x', 1, 'cash', $2)`,
          [listrik, ids.owner]
        )
      ),
      /permission denied/
    )
    await assert.rejects(asUser(db, ids.owner, () => db.query(`delete from expenses`)), /permission denied/)
    await assert.rejects(asUser(db, ids.owner, () => db.query(`update expenses set amount = 1`)), /permission denied/)
    await assert.rejects(asUser(db, ids.owner, () => db.query(`delete from expense_categories`)), /permission denied/)
  })
})
