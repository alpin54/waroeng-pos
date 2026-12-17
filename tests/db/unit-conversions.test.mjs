import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, rpc } from "./harness.mjs"

let db
const unitPack = randomUUID()

before(async () => {
  db = await createDb()
  await db.query(`insert into units (id, code, name, is_base_unit) values ($1, 'pack', 'Pack', false)`, [unitPack])
})

after(async () => {
  await db?.close()
})

const save = (user, body) => rpc(db, user, `select save_unit_conversion($1) as r`, [body]).then((r) => r.r)
const remove = (user, id) => rpc(db, user, `select delete_unit_conversion($1) as r`, [id]).then((r) => r.r)
const convert = async (item, unit, qty) =>
  Number((await db.query(`select convert_to_base_quantity($1, $2, $3, false) as q`, [item, unit, qty])).rows[0].q)

describe("unit conversions", () => {
  test("item-specific factors override the global one", async () => {
    await save(ids.admin, { from_unit_id: unitPack, to_unit_id: ids.unitPcs, factor: 10 })
    await save(ids.admin, { from_unit_id: unitPack, to_unit_id: ids.unitPcs, factor: 50, inventory_item_id: ids.kemasan })
    assert.equal(await convert(ids.dada, unitPack, 1), 10)
    assert.equal(await convert(ids.kemasan, unitPack, 2), 100)
  })

  test("conversions work in either direction", async () => {
    // Entered as 1 g = 0.001 kg for beras only; recipe lines in kg still resolve.
    await save(ids.owner, { from_unit_id: ids.unitGram, to_unit_id: ids.unitKg, factor: 0.001, inventory_item_id: ids.beras })
    assert.equal(await convert(ids.beras, ids.unitKg, 0.1), 100)
  })

  test("one definition per pair and scope, in either direction", async () => {
    await assert.rejects(save(ids.admin, { from_unit_id: ids.unitPcs, to_unit_id: unitPack, factor: 0.1 }), /sudah ada/)
    await assert.rejects(save(ids.admin, { from_unit_id: unitPack, to_unit_id: unitPack, factor: 1 }), /berbeda/)
    await assert.rejects(save(ids.admin, { from_unit_id: unitPack, to_unit_id: ids.unitGram, factor: 0 }), /lebih dari 0/)
  })

  test("a delete that would break a recipe is refused; updates are audited", async () => {
    const { rows } = await db.query(
      `select id from unit_conversions where from_unit_id = $1 and to_unit_id = $2 and inventory_item_id is null`,
      [ids.unitKg, ids.unitGram]
    )
    const globalKg = rows[0].id
    // beras has its own g<->kg conversion now, so the global one may go.
    await remove(ids.owner, globalKg)
    const item = await db.query(
      `select id from unit_conversions where inventory_item_id = $1 and from_unit_id = $2`,
      [ids.beras, ids.unitGram]
    )
    await assert.rejects(remove(ids.owner, item.rows[0].id), /masih dipakai resep/)
    await assert.rejects(
      save(ids.owner, { id: item.rows[0].id, from_unit_id: unitPack, to_unit_id: ids.unitGram, factor: 1000, inventory_item_id: ids.beras }),
      /Resep yang memakai Beras/
    )

    await save(ids.owner, {
      id: item.rows[0].id,
      from_unit_id: ids.unitGram,
      to_unit_id: ids.unitKg,
      factor: 0.002,
      inventory_item_id: ids.beras,
    })
    assert.equal(await convert(ids.beras, ids.unitKg, 0.1), 50)
    const audit = await db.query(`select action from audit_logs where entity_type = 'unit_conversion' order by created_at`)
    assert.deepEqual(audit.rows.map((a) => a.action), [
      "unit_conversion.create",
      "unit_conversion.create",
      "unit_conversion.create",
      "unit_conversion.delete",
      "unit_conversion.update",
    ])
  })

  test("cashiers and direct writes are refused", async () => {
    await assert.rejects(save(ids.cashier1, { from_unit_id: unitPack, to_unit_id: ids.unitGram, factor: 5 }), /owner atau admin/)
    await assert.rejects(
      asUser(db, ids.admin, () => db.query(`update unit_conversions set factor = 2`)),
      /permission denied/
    )
  })
})
