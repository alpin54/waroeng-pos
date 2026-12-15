import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"

import { asUser, balance, createDb, ids, openingBalance, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
  await openingBalance(db, ids.dada, ids.locWh, 100, 2000)
  await openingBalance(db, ids.beras, ids.locWh, 10000, 12)
})

after(async () => {
  await db?.close()
})

const create = (userId, payload) =>
  rpc(db, userId, `select create_stock_transfer($1) as r`, [payload]).then((row) => row.r)

const receive = (userId, payload) =>
  rpc(db, userId, `select receive_stock_transfer($1) as r`, [payload]).then((row) => row.r)

async function transferLines(transferId) {
  const { rows } = await db.query(
    `select id, inventory_item_id, quantity_sent::float8 as sent, unit_cost::float8 as unit_cost
     from stock_transfer_items where transfer_id = $1 order by inventory_item_id`,
    [transferId]
  )
  return rows
}

describe("stock transfer workflow", () => {
  test("dispatch deducts source stock and snapshots the average cost", async () => {
    const result = await create(ids.admin, {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      dispatch: true,
      items: [
        { inventory_item_id: ids.dada, quantity: 10 },
        { inventory_item_id: ids.beras, quantity: 1000 },
      ],
    })

    assert.equal(result.status, "in_transit")
    assert.match(result.transfer_number, /^TRF-\d{8}-\d{6}$/)
    assert.equal((await balance(db, ids.dada, ids.locWh)).qty, 90)
    assert.equal((await balance(db, ids.beras, ids.locWh)).qty, 9000)
    // Nothing arrives at the destination until it is received.
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, 0)

    const lines = await transferLines(result.transfer_id)
    assert.deepEqual(
      lines.map((l) => l.unit_cost),
      [2000, 12]
    )
  })

  test("full receipt preserves the transferred cost at the destination", async () => {
    const { transfer_id } = await create(ids.admin, {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      dispatch: true,
      items: [{ inventory_item_id: ids.dada, quantity: 5 }],
    })
    const [line] = await transferLines(transfer_id)

    const before = await balance(db, ids.dada, ids.loc1)
    const result = await receive(ids.admin, {
      transfer_id,
      items: [{ transfer_item_id: line.id, quantity_received: 5 }],
    })

    assert.equal(result.status, "received")
    const afterBal = await balance(db, ids.dada, ids.loc1)
    assert.equal(afterBal.qty, before.qty + 5)
    assert.equal(afterBal.cost, 2000)

    await assert.rejects(
      receive(ids.admin, { transfer_id, items: [{ transfer_item_id: line.id, quantity_received: 5 }] }),
      /tidak dapat diterima/
    )
    assert.equal((await balance(db, ids.dada, ids.loc1)).qty, afterBal.qty, "duplicate receipt must not add stock")
  })

  test("short receipt books the missing quantity as a recognised loss", async () => {
    const { transfer_id } = await create(ids.owner, {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc2,
      dispatch: true,
      items: [{ inventory_item_id: ids.dada, quantity: 8 }],
    })
    const [line] = await transferLines(transfer_id)

    await assert.rejects(
      receive(ids.owner, { transfer_id, items: [{ transfer_item_id: line.id, quantity_received: 9 }] }),
      /melebihi/
    )
    await assert.rejects(receive(ids.owner, { transfer_id, items: [] }), /setiap item/)

    const result = await receive(ids.owner, {
      transfer_id,
      items: [{ transfer_item_id: line.id, quantity_received: 6, notes: "2 pcs rusak" }],
    })
    assert.equal(Number(result.shortage_value), 4000)
    assert.equal((await balance(db, ids.dada, ids.loc2)).qty, 6)

    const { rows } = await db.query(
      `select quantity::float8 as qty, total_cost::float8 as total, location_id from inventory_wastes
       where notes like $1`,
      [`%${(await db.query(`select transfer_number from stock_transfers where id = $1`, [transfer_id])).rows[0].transfer_number}%`]
    )
    assert.deepEqual(rows, [{ qty: 2, total: 4000, location_id: ids.locWh }])
  })

  test("insufficient source stock rolls back the whole transfer", async () => {
    const { rows: beforeRows } = await db.query(`select count(*)::int as n from stock_transfers`)
    await assert.rejects(
      create(ids.admin, {
        source_location_id: ids.locWh,
        destination_location_id: ids.loc1,
        dispatch: true,
        items: [{ inventory_item_id: ids.dada, quantity: 100000 }],
      }),
      /tidak mencukupi/
    )
    const { rows: afterRows } = await db.query(`select count(*)::int as n from stock_transfers`)
    assert.equal(afterRows[0].n, beforeRows[0].n)
  })

  test("cancelling an in-transit transfer returns stock to the source", async () => {
    const start = await balance(db, ids.dada, ids.locWh)
    const { transfer_id } = await create(ids.admin, {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      dispatch: true,
      items: [{ inventory_item_id: ids.dada, quantity: 3 }],
    })
    assert.equal((await balance(db, ids.dada, ids.locWh)).qty, start.qty - 3)

    await assert.rejects(rpc(db, ids.admin, `select cancel_stock_transfer($1, '')`, [transfer_id]), /Alasan/)
    await rpc(db, ids.admin, `select cancel_stock_transfer($1, 'Salah input')`, [transfer_id])

    const end = await balance(db, ids.dada, ids.locWh)
    assert.equal(end.qty, start.qty)
    assert.equal(end.cost, start.cost)
    await assert.rejects(
      rpc(db, ids.admin, `select cancel_stock_transfer($1, 'lagi')`, [transfer_id]),
      /tidak dapat dibatalkan/
    )
  })

  test("draft transfers can be dispatched later, only once", async () => {
    const { transfer_id, status } = await create(ids.admin, {
      source_location_id: ids.locWh,
      destination_location_id: ids.loc1,
      items: [{ inventory_item_id: ids.beras, quantity: 500 }],
    })
    assert.equal(status, "draft")
    await rpc(db, ids.admin, `select dispatch_stock_transfer($1)`, [transfer_id])
    await assert.rejects(rpc(db, ids.admin, `select dispatch_stock_transfer($1)`, [transfer_id]), /sudah diproses/)
  })

  test("input validation", async () => {
    await assert.rejects(
      create(ids.admin, {
        source_location_id: ids.locWh,
        destination_location_id: ids.locWh,
        items: [{ inventory_item_id: ids.dada, quantity: 1 }],
      }),
      /tidak boleh sama/
    )
    await assert.rejects(
      create(ids.admin, {
        source_location_id: ids.locWh,
        destination_location_id: ids.loc1,
        items: [
          { inventory_item_id: ids.dada, quantity: 1 },
          { inventory_item_id: ids.dada, quantity: 2 },
        ],
      }),
      /lebih dari sekali/
    )
    await assert.rejects(
      create(ids.admin, { source_location_id: ids.locWh, destination_location_id: ids.loc1 }),
      /Minimal satu item/
    )
  })
})

describe("stock transfer authorization", () => {
  test("cashiers cannot create transfers", async () => {
    await assert.rejects(
      create(ids.cashier1, {
        source_location_id: ids.loc1,
        destination_location_id: ids.locWh,
        items: [{ inventory_item_id: ids.dada, quantity: 1 }],
      }),
      /owner atau admin/
    )
  })

  test("admins are limited to their outlets plus the central warehouse", async () => {
    await assert.rejects(
      create(ids.admin, {
        source_location_id: ids.locWh,
        destination_location_id: ids.loc2,
        items: [{ inventory_item_id: ids.dada, quantity: 1 }],
      }),
      /Lokasi tujuan/
    )
  })

  test("transfers cannot be written directly through the API", async () => {
    await assert.rejects(
      asUser(db, ids.admin, () =>
        db.query(
          `insert into stock_transfers (transfer_number, source_location_id, destination_location_id, requested_by)
           values ('X-1', $1, $2, $3)`,
          [ids.locWh, ids.loc1, ids.admin]
        )
      ),
      /row-level security/
    )
    // With no UPDATE policy, RLS filters every row out: the update is a no-op.
    const updated = await asUser(db, ids.admin, () =>
      db.query(`update stock_transfers set status = 'received' where status = 'in_transit'`)
    )
    assert.equal(updated.affectedRows ?? 0, 0)
  })
})
