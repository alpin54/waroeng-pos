import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, balance, createDb, ids, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  await openingBalance(db, ids.beras, ids.loc1, 10000, 12) // gram
  await openingBalance(db, ids.dada, ids.loc1, 50, 6000)
  await openingBalance(db, ids.paha, ids.loc1, 40, 5000)
  await openingBalance(db, ids.dada, ids.loc2, 20, 6100)
  await openingBalance(db, ids.kemasan, ids.locWh, 100, 500)
})

after(async () => {
  await db?.close()
})

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date())

const submit = (user, body) =>
  rpc(db, user, `select submit_stock_opname($1) as r`, [
    { idempotency_key: randomUUID(), opname_date: today(), notes: "", ...body },
  ]).then((row) => row.r)
const approve = (user, id) => rpc(db, user, `select approve_stock_opname($1) as r`, [id]).then((row) => row.r)
const reject = (user, id, reason) => rpc(db, user, `select reject_stock_opname($1, $2) as r`, [id, reason]).then((row) => row.r)
const waste = (user, body) =>
  rpc(db, user, `select record_inventory_waste($1) as r`, [{ idempotency_key: randomUUID(), notes: "", ...body }]).then(
    (row) => row.r
  )

async function opnameLines(id) {
  const { rows } = await db.query(
    `select inventory_item_id, system_quantity::float8 as sys, actual_quantity::float8 as actual,
            unit_cost::float8 as cost, difference_value::float8 as value
     from stock_opname_items where opname_id = $1`,
    [id]
  )
  return rows
}

describe("stock opname", () => {
  test("the database snapshots system quantity and cost; client values are ignored", async () => {
    const r = await submit(ids.admin, {
      location_id: ids.loc1,
      items: [
        { inventory_item_id: ids.beras, actual_quantity: 9500, reason: "Tumpah", system_quantity: 1, unit_cost: 99999 },
      ],
    })
    assert.match(r.opname_number, /^SO-/)
    const [line] = await opnameLines(r.opname_id)
    assert.equal(line.sys, 10000)
    assert.equal(line.cost, 12)
    assert.equal(line.value, -6000)
    const { rows } = await db.query(`select status from stock_opnames where id = $1`, [r.opname_id])
    assert.equal(rows[0].status, "submitted")
    // Stock does not move until approval.
    assert.equal((await balance(db, ids.beras, ids.loc1)).qty, 10000)

    await approve(ids.owner, r.opname_id)
    assert.equal((await balance(db, ids.beras, ids.loc1)).qty, 9500)
  })

  test("a difference needs a reason; a matching count does not", async () => {
    await assert.rejects(
      submit(ids.admin, { location_id: ids.loc1, items: [{ inventory_item_id: ids.paha, actual_quantity: 39 }] }),
      /Alasan selisih/
    )
    const ok = await submit(ids.admin, { location_id: ids.loc1, items: [{ inventory_item_id: ids.paha, actual_quantity: 40 }] })
    const result = await approve(ids.admin, ok.opname_id)
    assert.equal(result.movements, 0)
    assert.equal((await balance(db, ids.paha, ids.loc1)).qty, 40)
  })

  test("submission is idempotent and rejects duplicate items", async () => {
    const key = randomUUID()
    const body = { idempotency_key: key, location_id: ids.loc1, items: [{ inventory_item_id: ids.paha, actual_quantity: 40 }] }
    const a = await submit(ids.admin, body)
    const b = await submit(ids.admin, body)
    assert.equal(a.opname_id, b.opname_id)
    assert.equal(b.replayed, true)
    await reject(ids.admin, a.opname_id, "Duplikat")

    await assert.rejects(
      submit(ids.admin, {
        location_id: ids.loc1,
        items: [
          { inventory_item_id: ids.paha, actual_quantity: 40 },
          { inventory_item_id: ids.paha, actual_quantity: 40 },
        ],
      }),
      /lebih dari sekali/
    )
  })

  test("losses leave at the current average cost; gains enter at the snapshot cost", async () => {
    const r = await submit(ids.owner, {
      location_id: ids.loc1,
      items: [
        { inventory_item_id: ids.dada, actual_quantity: 48, reason: "Hilang" },
        { inventory_item_id: ids.paha, actual_quantity: 42, reason: "Salah hitung sebelumnya" },
      ],
    })
    // A cheaper purchase lands between count and approval.
    await db.query(`select record_inventory_movement($1, $2, 'purchase', 50, 5000, 'test', null, $3, 'beli')`, [
      ids.dada,
      ids.loc1,
      ids.owner,
    ])
    assert.equal((await balance(db, ids.dada, ids.loc1)).cost, 5500)

    await approve(ids.owner, r.opname_id)
    const dada = await balance(db, ids.dada, ids.loc1)
    assert.equal(dada.qty, 98)
    assert.equal(dada.cost, 5500)
    const paha = await balance(db, ids.paha, ids.loc1)
    assert.equal(paha.qty, 42)
    assert.equal(paha.cost, 5000)

    const lines = await opnameLines(r.opname_id)
    assert.equal(lines.find((l) => l.inventory_item_id === ids.dada).value, -11000)
    assert.equal(lines.find((l) => l.inventory_item_id === ids.paha).value, 10000)

    const { rows } = await db.query(
      `select movement_type, quantity::float8 as qty, total_cost::float8 as total from inventory_movements
       where reference_id = $1 order by quantity`,
      [r.opname_id]
    )
    assert.deepEqual(
      rows.map((m) => [m.movement_type, m.qty, m.total]),
      [
        ["stock_opname", -2, -11000],
        ["stock_opname", 2, 10000],
      ]
    )

    await assert.rejects(approve(ids.owner, r.opname_id), /sudah diproses/)
    const audit = await db.query(`select action from audit_logs where entity_id = $1 order by created_at`, [r.opname_id])
    assert.deepEqual(
      audit.rows.map((a) => a.action),
      ["stock_opname.submit", "stock_opname.approve"]
    )
  })

  test("an item cannot be in two pending opnames at the same location", async () => {
    const first = await submit(ids.admin, {
      location_id: ids.loc1,
      items: [{ inventory_item_id: ids.beras, actual_quantity: 9400, reason: "Susut" }],
    })
    await assert.rejects(
      submit(ids.admin, { location_id: ids.loc1, items: [{ inventory_item_id: ids.beras, actual_quantity: 9500 }] }),
      /belum disetujui/
    )
    await reject(ids.owner, first.opname_id, "Hitung ulang")
    assert.equal((await balance(db, ids.beras, ids.loc1)).qty, 9500)
    await assert.rejects(approve(ids.owner, first.opname_id), /sudah diproses/)
    await assert.rejects(reject(ids.owner, first.opname_id, "lagi"), /sudah diproses/)
  })

  test("approval fails clearly when stock dropped below the counted loss", async () => {
    const r = await submit(ids.admin, {
      location_id: ids.loc1,
      items: [{ inventory_item_id: ids.paha, actual_quantity: 2, reason: "Rusak" }],
    })
    await waste(ids.admin, { location_id: ids.loc1, inventory_item_id: ids.paha, quantity: 30, reason: "ayam_basi" })
    await assert.rejects(approve(ids.owner, r.opname_id), /lebih kecil dari selisih opname/)
    assert.equal((await balance(db, ids.paha, ids.loc1)).qty, 12)
    await reject(ids.owner, r.opname_id, "Stok sudah berubah")
  })

  test("location access: admin is limited to assigned outlets and central; cashiers are denied", async () => {
    const line = [{ inventory_item_id: ids.dada, actual_quantity: 20 }]
    await assert.rejects(submit(ids.admin, { location_id: ids.loc2, items: line }), /akses ke lokasi/)
    await assert.rejects(submit(ids.cashier1, { location_id: ids.loc1, items: line }), /owner atau admin/)
    const own = await submit(ids.owner, { location_id: ids.loc2, items: line })
    await assert.rejects(approve(ids.admin, own.opname_id), /akses ke lokasi/)
    await approve(ids.owner, own.opname_id)

    const wh = await submit(ids.admin, { location_id: ids.locWh, items: [{ inventory_item_id: ids.kemasan, actual_quantity: 100 }] })
    await approve(ids.admin, wh.opname_id)
  })

  test("future dates and empty counts are rejected", async () => {
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
    await assert.rejects(
      submit(ids.admin, { location_id: ids.loc1, opname_date: future, items: [{ inventory_item_id: ids.paha, actual_quantity: 12 }] }),
      /masa depan/
    )
    await assert.rejects(submit(ids.admin, { location_id: ids.loc1, items: [] }), /minimal satu item/)
    await assert.rejects(
      submit(ids.admin, { location_id: ids.loc1, items: [{ inventory_item_id: ids.paha, actual_quantity: -1 }] }),
      /tidak valid/
    )
  })
})

describe("inventory waste", () => {
  test("deducts stock at average cost, links the movement, and is idempotent", async () => {
    const before = await balance(db, ids.dada, ids.loc1)
    const key = randomUUID()
    const body = { idempotency_key: key, location_id: ids.loc1, inventory_item_id: ids.dada, quantity: 3, reason: "ayam_rusak" }
    const a = await waste(ids.admin, body)
    const b = await waste(ids.admin, body)
    assert.equal(a.waste_id, b.waste_id)
    assert.equal(b.replayed, true)
    assert.equal(a.total_cost, 3 * before.cost)

    const after = await balance(db, ids.dada, ids.loc1)
    assert.equal(after.qty, before.qty - 3)
    assert.equal(after.cost, before.cost)

    const { rows } = await db.query(
      `select w.total_cost::float8 as cost, m.movement_type, m.quantity::float8 as qty, m.reference_id
       from inventory_wastes w join inventory_movements m on m.id = w.movement_id where w.id = $1`,
      [a.waste_id]
    )
    assert.equal(rows[0].movement_type, "waste")
    assert.equal(rows[0].qty, -3)
    assert.equal(rows[0].reference_id, a.waste_id)
    assert.equal(rows[0].cost, 3 * before.cost)
  })

  test("rejects more than on hand, non-positive quantities and unexplained 'lainnya'", async () => {
    const base = { location_id: ids.loc1, inventory_item_id: ids.paha, reason: "ayam_basi" }
    await assert.rejects(waste(ids.admin, { ...base, quantity: 1000 }), /tidak mencukupi/)
    await assert.rejects(waste(ids.admin, { ...base, quantity: 0 }), /lebih dari 0/)
    await assert.rejects(waste(ids.admin, { ...base, quantity: 1, reason: "lainnya" }), /Keterangan wajib/)
    await waste(ids.admin, { ...base, quantity: 1, reason: "lainnya", notes: "Jatuh" })
    await assert.rejects(waste(ids.admin, { ...base, location_id: ids.loc2, inventory_item_id: ids.dada, quantity: 1 }), /akses/)
    await assert.rejects(waste(ids.cashier1, { ...base, quantity: 1 }), /owner atau admin/)
  })

  test("waste and opname write-downs reach the P&L as inventory losses", async () => {
    const { r } = await rpc(db, ids.owner, `select financial_report($1, $1, $2) as r`, [today(), ids.outlet1])
    const { rows } = await db.query(
      `select coalesce(sum(total_cost), 0)::float8 as v from inventory_wastes where location_id = $1`,
      [ids.loc1]
    )
    assert.equal(Number(r.loss_waste), rows[0].v)
    // beras -500 × 12 and dada -2 × 5500, gains of 2 × 5000 offset: net write-down 7000.
    assert.equal(Number(r.loss_stock_adjustment), 7000)
  })
})

describe("inventory write lockdown and scoping", () => {
  test("direct writes to opname, waste, payment and ledger tables are denied", async () => {
    const attempts = [
      [`insert into stock_opnames (opname_number, location_id, created_by) values ('X', $1, $2)`, [ids.loc1, ids.admin]],
      [`update stock_opnames set status = 'approved'`, []],
      [
        `insert into inventory_wastes (inventory_item_id, location_id, quantity, reason, recorded_by) values ($1, $2, 1, 'lainnya', $3)`,
        [ids.dada, ids.loc1, ids.admin],
      ],
      [`insert into purchase_payments (purchase_id, amount, payment_method) values (gen_random_uuid(), 1, 'cash')`, []],
      [`update inventory_balances set quantity_on_hand = 999`, []],
      [`select record_inventory_movement($1, $2, 'opening_balance', 5, 1, 'x', null, $3)`, [ids.dada, ids.loc1, ids.admin]],
      [`select next_document_number('SO')`, []],
    ]
    for (const [sql, params] of attempts) {
      await assert.rejects(
        asUser(db, ids.admin, () => db.query(sql, params)),
        /permission denied|row-level security/,
        sql
      )
    }
  })

  test("admins only read stock, movements and opnames of their locations", async () => {
    const read = (user, sql, params = []) => asUser(db, user, async () => (await db.query(sql, params)).rows)
    const locs = (rows) => [...new Set(rows.map((r) => r.location_id))].sort()

    const adminBalances = await read(ids.admin, `select location_id from inventory_balances`)
    assert.deepEqual(locs(adminBalances), [ids.loc1, ids.locWh].sort())
    const ownerBalances = await read(ids.owner, `select location_id from inventory_balances`)
    assert.ok(locs(ownerBalances).includes(ids.loc2))

    assert.equal((await read(ids.admin, `select 1 from inventory_movements where location_id = $1`, [ids.loc2])).length, 0)
    assert.equal((await read(ids.admin, `select 1 from stock_opnames where location_id = $1`, [ids.loc2])).length, 0)
    assert.ok((await read(ids.owner, `select 1 from stock_opnames where location_id = $1`, [ids.loc2])).length > 0)
    assert.equal(
      (
        await read(
          ids.admin,
          `select 1 from stock_opname_items i join stock_opnames o on o.id = i.opname_id where o.location_id = $1`,
          [ids.loc2]
        )
      ).length,
      0
    )
    assert.equal((await read(ids.cashier1, `select 1 from inventory_balances`)).length, 0)
  })
})
