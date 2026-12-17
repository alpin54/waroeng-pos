// Access rules on the app side: safe post-login redirects, and the sidebar
// menu agreeing with the role check each page performs on the server (a
// menu link a role cannot open is a dead end; a page that is less
// restrictive than its menu entry is a hole).

import { describe, test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { safeRedirectPath } from "@/lib/utils/safe-redirect"
import { NAV_GROUPS } from "@/lib/navigation"

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/app/(dashboard)")

describe("post-login redirect", () => {
  test("same-site paths are kept, with query and hash", () => {
    assert.equal(safeRedirectPath("/reports?tab=laba-rugi#x"), "/reports?tab=laba-rugi#x")
    assert.equal(safeRedirectPath("/sales/history"), "/sales/history")
    assert.equal(safeRedirectPath(null), "/dashboard")
    assert.equal(safeRedirectPath(""), "/dashboard")
  })

  test("anything that could leave the site falls back to the dashboard", () => {
    for (const evil of [
      "https://example.com",
      "//example.com",
      "/\\example.com",
      "\\\\example.com",
      "%2F%2Fexample.com",
      "/%5Cexample.com",
      "/\t/example.com",
      "javascript:alert(1)",
      "dashboard",
      "/login",
      "%E0%A4%A",
    ]) {
      assert.equal(safeRedirectPath(evil), "/dashboard", evil)
    }
  })
})

function pageRoles(href) {
  const file = path.join(appDir, href, "page.tsx")
  const source = fs.readFileSync(file, "utf8")
  const redirect = source.match(/redirect\("([^"]+)"\)/)
  const guard = source.match(/assertRole\(session,\s*\[([^\]]*)\]\)/)
  if (!guard && redirect) return pageRoles(redirect[1])
  assert.ok(guard, `${href} has no server-side role check`)
  return guard[1].match(/"(\w+)"/g).map((s) => s.slice(1, -1)).sort()
}

describe("menu entries match the pages' server-side role checks", () => {
  const entries = NAV_GROUPS.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]))

  for (const entry of entries) {
    test(`${entry.title} (${entry.href})`, () => {
      assert.deepEqual(pageRoles(entry.href), [...entry.roles].sort())
    })
  }

  test("every dashboard page checks the role on the server", () => {
    const pages = []
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) walk(p)
        else if (e.name === "page.tsx") pages.push("/" + path.relative(appDir, dir))
      }
    }
    walk(appDir)
    assert.ok(pages.length >= 25)
    for (const href of pages) assert.ok(pageRoles(href).length > 0, href)
  })
})
