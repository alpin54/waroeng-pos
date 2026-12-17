import { describe, test } from "node:test"
import assert from "node:assert/strict"

import { parseNotifications } from "@/features/notifications/parse"

const base = { kind: "x", title: "T", detail: "d", count: 2, href: "/sales/refunds", tone: "warning" }

describe("parseNotifications", () => {
  test("keeps valid entries and orders them danger first", () => {
    const items = parseNotifications({
      items: [
        { ...base, kind: "a", tone: "neutral", amount: "11000.00" },
        { ...base, kind: "b", tone: "danger" },
        { ...base, kind: "c" },
      ],
    })
    assert.deepEqual(items.map((i) => i.kind), ["b", "c", "a"])
    assert.equal(items[2].amount, 11000)
    assert.equal("amount" in items[0], false)
  })

  test("only links inside the app", () => {
    for (const href of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/a/../b?x=1", 5]) {
      assert.equal(parseNotifications({ items: [{ ...base, href }] })[0].href, "/dashboard", String(href))
    }
    assert.equal(parseNotifications({ items: [base] })[0].href, "/sales/refunds")
  })

  test("drops malformed or empty entries and tolerates bad payloads", () => {
    assert.deepEqual(parseNotifications(null), [])
    assert.deepEqual(parseNotifications({ items: "no" }), [])
    const items = parseNotifications({
      items: [null, { ...base, count: 0 }, { ...base, title: 3 }, { ...base, count: "x" }, { ...base, tone: "loud" }],
    })
    assert.equal(items.length, 1)
    assert.equal(items[0].tone, "neutral")
  })
})
