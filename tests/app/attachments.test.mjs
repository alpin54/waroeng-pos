// Attachment checks on the app side: file type from content, and storage
// paths built by the app being accepted by set_document_attachment.

import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"

import { createDb, ids, rpc } from "../db/harness.mjs"
import { attachmentPath, detectAttachmentType } from "@/lib/utils/file-type"

const bytes = (...b) => Uint8Array.from(b)
const text = (s) => new TextEncoder().encode(s)

describe("file type is detected from content", () => {
  test("PDF, JPEG, PNG and WEBP are recognised", () => {
    assert.equal(detectAttachmentType(text("%PDF-1.7\n...")), "pdf")
    assert.equal(detectAttachmentType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10)), "jpg")
    assert.equal(detectAttachmentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), "png")
    assert.equal(detectAttachmentType(text("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ")), "webp")
  })

  test("anything else is refused, whatever its name says", () => {
    for (const content of ["<html><script>alert(1)</script>", "PK\u0003\u0004", "MZ\u0090", "%PD", "RIFF....WAVE", ""]) {
      assert.equal(detectAttachmentType(text(content)), null, JSON.stringify(content))
    }
  })
})

describe("paths built by the app are accepted by the database", () => {
  let db
  before(async () => {
    db = await createDb()
  })
  after(async () => {
    await db?.close()
  })

  test("every type, for a purchase", async () => {
    const { r } = await rpc(db, ids.owner, `select record_other_purchase($1) as r`, [
      {
        supplier_id: ids.supplier, receiving_location_id: ids.loc1, paid_amount: 0,
        items: [{ inventory_item_id: ids.beras, quantity: 1, unit_id: ids.unitKg, unit_price: 1000 }],
      },
    ])
    for (const ext of ["pdf", "jpg", "png", "webp"]) {
      const path = attachmentPath("purchase", r.purchase_id, ext)
      const res = await rpc(db, ids.owner, `select set_document_attachment('purchase', $1, $2) as r`, [r.purchase_id, path])
      assert.equal(res.r.attachment, path)
    }
    // A path for another record is refused.
    await assert.rejects(
      rpc(db, ids.owner, `select set_document_attachment('purchase', $1, $2)`, [r.purchase_id, attachmentPath("purchase", randomUUID(), "pdf")]),
      /tidak valid/
    )
  })
})
