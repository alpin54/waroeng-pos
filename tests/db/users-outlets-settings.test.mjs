import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { asUser, createDb, ids, openingBalance, openShift, rpc } from "./harness.mjs"

let db

before(async () => {
  db = await createDb()
})

after(async () => {
  await db?.close()
})

const call = (user, sql, params = []) => rpc(db, user, sql, params).then((row) => (row ? Object.values(row)[0] : row))

// What the server action does: the Auth admin API creates the auth user
// with the role in app metadata (simulated here as superuser), then the
// acting user finishes the setup through the RPC.
async function createAuthUser(role, name = "Baru") {
  const id = randomUUID()
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values ($1, $2, $3, $4)`, [
    id,
    `${id.slice(0, 8)}@test`,
    { full_name: name },
    { role },
  ])
  return id
}

const setup = (actor, userId, body) => call(actor, `select setup_new_user($1, $2)`, [userId, body])
const update = (actor, userId, body) => call(actor, `select update_user_access($1, $2)`, [userId, body])
const authorize = (actor, role, outlets) => call(actor, `select authorize_user_creation($1, $2)`, [role, outlets])

async function profile(id) {
  const { rows } = await db.query(
    `select full_name, role::text, is_active,
            coalesce((select array_agg(outlet_id::text order by outlet_id) from user_outlets where user_id = $1), '{}') as outlets
     from profiles where id = $1`,
    [id]
  )
  return rows[0]
}

describe("user management", () => {
  test("owner creates an admin; admin creates a cashier for their own outlet", async () => {
    assert.equal(await authorize(ids.owner, "admin", [ids.outlet2]), true)
    const adminId = await createAuthUser("admin")
    await setup(ids.owner, adminId, { full_name: "Admin Dua", phone: "0812", role: "admin", outlet_ids: [ids.outlet2] })
    assert.deepEqual(await profile(adminId), { full_name: "Admin Dua", role: "admin", is_active: true, outlets: [ids.outlet2] })

    assert.equal(await authorize(ids.admin, "cashier", [ids.outlet1]), true)
    const cashier = await createAuthUser("cashier")
    await setup(ids.admin, cashier, { full_name: "Kasir Tiga", phone: "", role: "cashier", outlet_ids: [ids.outlet1] })
    assert.equal((await profile(cashier)).is_active, true)

    const { rows } = await db.query(`select action, actor_id from audit_logs where entity_id = $1`, [cashier])
    assert.deepEqual(rows, [{ action: "user.create", actor_id: ids.admin }])
  })

  test("admins cannot create admins/owners or assign outlets they do not have", async () => {
    await assert.rejects(authorize(ids.admin, "admin", [ids.outlet1]), /hanya dapat mengelola akun kasir/)
    await assert.rejects(authorize(ids.admin, "owner", []), /hanya dapat mengelola akun kasir/)
    await assert.rejects(authorize(ids.admin, "cashier", [ids.outlet2]), /outlet Anda sendiri/)
    await assert.rejects(authorize(ids.admin, "cashier", []), /minimal satu outlet/)
    await assert.rejects(authorize(ids.cashier1, "cashier", [ids.outlet1]), /owner atau admin/)
  })

  test("setup cannot hijack an existing account or be replayed", async () => {
    await assert.rejects(
      setup(ids.admin, ids.cashier1, { full_name: "Ambil Alih", role: "cashier", outlet_ids: [ids.outlet1] }),
      /tidak dapat disiapkan ulang/
    )
    const fresh = await createAuthUser("cashier")
    await setup(ids.owner, fresh, { full_name: "Kasir Empat", role: "cashier", outlet_ids: [ids.outlet2] })
    await assert.rejects(
      setup(ids.owner, fresh, { full_name: "Lagi", role: "cashier", outlet_ids: [ids.outlet1] }),
      /tidak dapat disiapkan ulang/
    )
    // Role must match what the Auth admin API stored.
    const other = await createAuthUser("cashier")
    await assert.rejects(setup(ids.owner, other, { full_name: "Naik", role: "admin", outlet_ids: [] }), /tidak dapat disiapkan ulang/)
  })

  test("admin edits only cashiers fully inside their outlets", async () => {
    await update(ids.admin, ids.cashier1, { full_name: "Kasir Satu", phone: "0813", role: "cashier", is_active: true, outlet_ids: [ids.outlet1] })
    assert.equal((await profile(ids.cashier1)).full_name, "Kasir Satu")

    await assert.rejects(
      update(ids.admin, ids.cashier2, { full_name: "X", role: "cashier", is_active: false, outlet_ids: [ids.outlet2] }),
      /tidak memiliki izin/
    )
    await assert.rejects(
      update(ids.admin, ids.cashier1, { full_name: "Kasir Satu", role: "admin", is_active: true, outlet_ids: [ids.outlet1] }),
      /hanya dapat mengelola akun kasir/
    )
    await assert.rejects(
      update(ids.admin, ids.cashier1, { full_name: "Kasir Satu", role: "cashier", is_active: true, outlet_ids: [ids.outlet1, ids.outlet2] }),
      /outlet Anda sendiri/
    )
    await assert.rejects(
      update(ids.admin, ids.owner, { full_name: "Owner", role: "owner", is_active: false, outlet_ids: [] }),
      /tidak memiliki izin/
    )
  })

  test("nobody changes their own role, status or outlets; the last owner stays", async () => {
    await assert.rejects(
      update(ids.admin, ids.admin, { full_name: "Admin", role: "admin", is_active: true, outlet_ids: [ids.outlet1, ids.outlet2] }),
      /akun Anda sendiri/
    )
    await assert.rejects(update(ids.admin, ids.admin, { full_name: "Admin", role: "owner", is_active: true, outlet_ids: [ids.outlet1] }), /akun Anda sendiri/)
    // Name and phone on one's own account are fine.
    await update(ids.admin, ids.admin, { full_name: "Admin Utama", phone: "0811", role: "admin", is_active: true, outlet_ids: [ids.outlet1] })
    assert.equal((await profile(ids.admin)).full_name, "Admin Utama")

    await assert.rejects(update(ids.owner, ids.owner, { full_name: "Owner", role: "owner", is_active: false, outlet_ids: [] }), /akun Anda sendiri/)

    const second = await createAuthUser("owner")
    await setup(ids.owner, second, { full_name: "Owner Dua", role: "owner", outlet_ids: [] })
    await update(second, ids.owner, { full_name: "Owner", role: "owner", is_active: false, outlet_ids: [] })
    await assert.rejects(update(second, second, { full_name: "Owner Dua", role: "admin", is_active: true, outlet_ids: [] }), /akun Anda sendiri/)
    // Re-activate the fixture owner for later tests.
    await update(second, ids.owner, { full_name: "Owner", role: "owner", is_active: true, outlet_ids: [] })
    await update(ids.owner, second, { full_name: "Owner Dua", role: "owner", is_active: false, outlet_ids: [] })
    const { rows } = await db.query(`select action from audit_logs where entity_id = $1 order by created_at`, [ids.owner])
    assert.deepEqual(rows.map((r) => r.action), ["user.deactivate", "user.activate"])
  })

  test("deactivated users lose outlet access immediately", async () => {
    const cashier = await createAuthUser("cashier")
    await setup(ids.admin, cashier, { full_name: "Kasir Lima", role: "cashier", outlet_ids: [ids.outlet1] })
    assert.equal(await call(cashier, `select auth_has_outlet_access($1)`, [ids.outlet1]), true)
    const r = await update(ids.admin, cashier, { full_name: "Kasir Lima", role: "cashier", is_active: false, outlet_ids: [ids.outlet1] })
    assert.equal(r.active_changed, true)
    assert.equal(await call(cashier, `select auth_has_outlet_access($1)`, [ids.outlet1]), false)
    await assert.rejects(openShift(db, cashier, ids.outlet1), /tidak aktif|akses/)
  })

  test("password resets are authorized and audited", async () => {
    assert.equal(await call(ids.admin, `select authorize_password_reset($1)`, [ids.cashier1]), true)
    await assert.rejects(call(ids.admin, `select authorize_password_reset($1)`, [ids.cashier2]), /tidak memiliki izin/)
    await assert.rejects(call(ids.admin, `select authorize_password_reset($1)`, [ids.owner]), /tidak memiliki izin/)
    await assert.rejects(call(ids.cashier1, `select authorize_password_reset($1)`, [ids.cashier1]), /owner atau admin/)
    const { rows } = await db.query(`select count(*)::int as n from audit_logs where action = 'user.password_reset'`)
    assert.equal(rows[0].n, 1)
  })

  test("list_users: owner sees everyone; admin sees manageable users and outlet colleagues", async () => {
    const all = await call(ids.owner, `select list_users()`)
    assert.ok(all.some((u) => u.id === ids.cashier2 && u.can_manage))
    assert.ok(all.every((u) => "email" in u && "last_sign_in_at" in u))

    const mine = await call(ids.admin, `select list_users()`)
    const byId = Object.fromEntries(mine.map((u) => [u.id, u]))
    assert.equal(byId[ids.cashier1].can_manage, true)
    assert.equal(byId[ids.admin].is_self, true)
    assert.equal(byId[ids.admin].can_manage, false)
    assert.equal(byId[ids.cashier2], undefined)
    assert.equal(byId[ids.owner], undefined)
    await assert.rejects(call(ids.cashier1, `select list_users()`), /owner atau admin/)
  })

  test("direct writes to profiles and user_outlets are denied", async () => {
    const attempts = [
      [`update profiles set role = 'owner' where id = $1`, [ids.admin]],
      [`update profiles set is_active = true where id = $1`, [ids.admin]],
      [`insert into user_outlets (user_id, outlet_id) values ($1, $2)`, [ids.admin, ids.outlet2]],
      [`delete from user_outlets where user_id = $1`, [ids.cashier1]],
    ]
    for (const [sql, params] of attempts) {
      await assert.rejects(asUser(db, ids.admin, () => db.query(sql, params)), /permission denied/, sql)
    }
  })
})

describe("outlet management", () => {
  const outlet = (extra = {}) => ({
    code: "out3",
    name: "Outlet 3",
    address: "Jl. Baru",
    phone: "",
    operating_hours: "10:00–22:00",
    receipt_footer_message: "Terima kasih",
    is_central_warehouse: false,
    is_active: true,
    ...extra,
  })
  const save = (actor, body) => call(actor, `select save_outlet($1)`, [body])

  test("owner creates an outlet with its stock location; codes are unique", async () => {
    const r = await save(ids.owner, outlet())
    assert.equal(r.created, true)
    const { rows } = await db.query(
      `select o.code, l.type::text, l.name from outlets o join inventory_locations l on l.outlet_id = o.id where o.id = $1`,
      [r.outlet_id]
    )
    assert.deepEqual(rows, [{ code: "OUT3", type: "outlet", name: "Lokasi Outlet 3" }])
    await assert.rejects(save(ids.owner, outlet({ name: "Lagi" })), /sudah dipakai/)
    await assert.rejects(save(ids.owner, outlet({ code: "x" })), /Kode outlet/)
    await assert.rejects(save(ids.admin, outlet({ code: "OUT9" })), /Hanya owner/)
  })

  test("admin edits details of assigned outlets only", async () => {
    const base = { id: ids.outlet1, code: "OUT1", name: "Outlet Satu", is_central_warehouse: false, is_active: true }
    await save(ids.admin, { ...base, receipt_footer_message: "Sampai jumpa" })
    const { rows } = await db.query(`select name, receipt_footer_message from outlets where id = $1`, [ids.outlet1])
    assert.deepEqual(rows[0], { name: "Outlet Satu", receipt_footer_message: "Sampai jumpa" })

    await assert.rejects(save(ids.admin, { ...base, id: ids.outlet2, code: "OUT2" }), /ditugaskan kepada Anda/)
    await assert.rejects(save(ids.admin, { ...base, code: "O1" }), /Hanya owner/)
    await assert.rejects(save(ids.admin, { ...base, is_active: false }), /Hanya owner/)
    await assert.rejects(save(ids.owner, { ...base, is_central_warehouse: true }), /tidak dapat diubah/)
  })

  test("an outlet with stock or an open shift cannot be deactivated", async () => {
    const base = { id: ids.outlet2, code: "OUT2", name: "Outlet 2", is_central_warehouse: false }
    await openingBalance(db, ids.beras, ids.loc2, 100, 10)
    await assert.rejects(save(ids.owner, { ...base, is_active: false }), /masih memiliki stok/)

    const r = await save(ids.owner, outlet({ code: "OUT4", name: "Outlet 4" }))
    await db.query(`insert into user_outlets (user_id, outlet_id) values ($1, $2)`, [ids.cashier2, r.outlet_id])
    await openShift(db, ids.cashier2, r.outlet_id)
    await assert.rejects(
      save(ids.owner, { ...outlet({ code: "OUT4", name: "Outlet 4" }), id: r.outlet_id, is_active: false }),
      /shift kasir/
    )

    const empty = await save(ids.owner, outlet({ code: "OUT5", name: "Outlet 5" }))
    await save(ids.owner, { ...outlet({ code: "OUT5", name: "Outlet 5" }), id: empty.outlet_id, is_active: false })
    const { rows } = await db.query(`select is_active from inventory_locations where outlet_id = $1`, [empty.outlet_id])
    assert.equal(rows[0].is_active, false)
    const audit = await db.query(`select action from audit_logs where entity_id = $1 order by created_at`, [empty.outlet_id])
    assert.deepEqual(audit.rows.map((a) => a.action), ["outlet.create", "outlet.deactivate"])
  })

  test("direct writes to outlets and locations are denied", async () => {
    for (const sql of [
      `update outlets set is_active = false`,
      `insert into outlets (code, name) values ('HACK', 'x')`,
      `insert into inventory_locations (outlet_id, type, name) values (null, 'warehouse', 'x')`,
    ]) {
      await assert.rejects(asUser(db, ids.admin, () => db.query(sql)), /permission denied/, sql)
    }
  })
})

describe("system settings", () => {
  const settings = (actor, values) => call(actor, `select update_app_settings($1)`, [values])

  test("owner updates whitelisted settings with validation and audit", async () => {
    const r = await settings(ids.owner, { "business.name": "  Ayam Penyet Bu Sri ", "pos.max_held_orders": 20, "pos.require_open_shift": true })
    assert.equal(r.changed, 2)
    const { rows } = await db.query(`select key, value from app_settings where key in ('business.name', 'pos.max_held_orders') order by key`)
    assert.deepEqual(rows, [
      { key: "business.name", value: "Ayam Penyet Bu Sri" },
      { key: "pos.max_held_orders", value: 20 },
    ])
    await assert.rejects(settings(ids.owner, { "pos.max_held_orders": 0 }), /1–200/)
    await assert.rejects(settings(ids.owner, { "pos.max_held_orders": 2.5 }), /1–200/)
    await assert.rejects(settings(ids.owner, { "pos.require_open_shift": "ya" }), /tidak valid/)
    await assert.rejects(settings(ids.owner, { "security.disable_rls": true }), /tidak dikenal/)
    await assert.rejects(settings(ids.admin, { "business.name": "Admin" }), /Hanya owner/)
    const audit = await db.query(`select after_data from audit_logs where action = 'settings.update'`)
    assert.equal(audit.rows.length, 1)
    assert.deepEqual(Object.keys(audit.rows[0].after_data).sort(), ["business.name", "pos.max_held_orders"])
  })

  test("payment methods: owner manages them; inactive types are refused at checkout", async () => {
    const save = (actor, body) => call(actor, `select save_payment_method($1)`, [body])
    const created = await save(ids.owner, { code: "ovo", name: "OVO", type: "other", is_active: true, sort_order: 5 })
    await assert.rejects(save(ids.owner, { code: "ovo", name: "OVO 2", type: "other" }), /sudah dipakai/)
    await assert.rejects(save(ids.admin, { code: "dana", name: "DANA", type: "other" }), /Hanya owner/)
    await assert.rejects(save(ids.owner, { id: created.id, code: "ovo", name: "OVO", type: "qris" }), /tidak dapat diubah/)

    const { rows } = await db.query(`select id from payment_methods where code = 'debit'`)
    await save(ids.owner, { id: rows[0].id, code: "debit", name: "Debit", type: "debit", is_active: false, sort_order: 4 })
    await assert.rejects(
      db.query(`insert into sale_payments (sale_id, payment_method, amount) values (gen_random_uuid(), 'debit', 1000)`),
      /sedang tidak aktif/
    )
    await assert.rejects(
      asUser(db, ids.admin, () => db.query(`update payment_methods set is_active = true`)),
      /permission denied/
    )
  })

  test("audit logs are readable by owners only", async () => {
    const read = (user) => asUser(db, user, async () => (await db.query(`select count(*)::int as n from audit_logs`)).rows[0].n)
    assert.ok((await read(ids.owner)) > 0)
    assert.equal(await read(ids.admin), 0)
    assert.equal(await read(ids.cashier1), 0)
  })
})
