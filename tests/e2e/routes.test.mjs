// End-to-end checks against the production build (`next build` first):
// starts `next start` and, without any session, requests every page.
// Read-only: no login, no data is written. Uses the Supabase URL and anon
// key from .env.local only for the session check.
//
// Run: npm run build && npm run test:e2e

import { after, before, describe, test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import fs from "node:fs"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const appDir = path.join(root, "src/app/(dashboard)")
let server
let base

async function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer()
    s.listen(0, () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
}

function dashboardPages() {
  const pages = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name === "page.tsx") pages.push("/" + path.relative(appDir, dir))
    }
  }
  walk(appDir)
  return pages.sort()
}

before(async () => {
  assert.ok(fs.existsSync(path.join(root, ".next/BUILD_ID")), "run `npm run build` first")
  const port = await freePort()
  base = `http://127.0.0.1:${port}`
  server = spawn(path.join(root, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "production" },
  })
  let output = ""
  server.stdout.on("data", (d) => (output += d))
  server.stderr.on("data", (d) => (output += d))
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(base + "/login")
      return
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  throw new Error("next start did not come up:\n" + output)
})

after(() => {
  server?.kill("SIGTERM")
})

const get = (p, init = {}) => fetch(base + p, { redirect: "manual", ...init })

describe("without a session", () => {
  const pages = ["/", ...dashboardPages()]

  test("finds every dashboard page", () => {
    assert.ok(pages.length >= 26, String(pages.length))
  })

  for (const page of pages) {
    test(`${page} redirects to the login page`, async () => {
      const res = await get(page)
      assert.equal(res.status, 307)
      const location = new URL(res.headers.get("location"), base)
      assert.equal(location.pathname, "/login")
      assert.equal(location.searchParams.get("redirect"), page)
      // No page content (figures, names) is sent with the redirect.
      assert.ok((await res.text()).length < 200)
    })
  }

  test("a forged auth cookie is not accepted", async () => {
    const res = await get("/reports", {
      headers: { cookie: "sb-access-token=forged; sb-x-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJmb3JnZWQifQ" },
    })
    assert.equal(res.status, 307)
    assert.equal(new URL(res.headers.get("location"), base).pathname, "/login")
  })

  test("server action endpoints refuse to run without a session", async () => {
    // A POST with a bogus action id must not reach any data.
    const res = await get("/reports", { method: "POST", headers: { "Next-Action": "0".repeat(42) } })
    assert.ok([307, 404, 405].includes(res.status), String(res.status))
  })
})

describe("login page", () => {
  test("renders the sign-in form in Indonesian", async () => {
    const res = await get("/login?redirect=https://example.com")
    assert.equal(res.status, 200)
    const html = await res.text()
    assert.match(html, /<html[^>]+lang="id"/)
    // The form itself renders in the browser (it reads ?redirect=); the card does not.
    assert.match(html, /Masuk ke Ayam Penyet POS/)
    assert.match(html, /email dan kata sandi/)
  })

  test("sends security headers", async () => {
    const res = await get("/login")
    assert.equal(res.headers.get("x-frame-options"), "DENY")
    assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/)
    assert.equal(res.headers.get("x-content-type-options"), "nosniff")
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
    assert.equal(res.headers.get("x-powered-by"), null)
  })

  test("the service-role key is not in any page or script sent to the browser", async () => {
    const env = fs.readFileSync(path.join(root, ".env.local"), "utf8")
    const secret = env.match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m)?.[1]?.trim().replace(/^"|"$/g, "")
    assert.ok(secret && secret.length > 20, "SUPABASE_SERVICE_ROLE_KEY missing in .env.local")
    const html = await (await get("/login")).text()
    assert.ok(!html.includes(secret))
    const scripts = [...html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1])
    assert.ok(scripts.length > 0)
    for (const s of scripts) assert.ok(!(await (await get(s)).text()).includes(secret), s)
    // Also every built client chunk, not just the ones the login page loads.
    const dir = path.join(root, ".next/static")
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
    for (const f of walk(dir).filter((f) => f.endsWith(".js"))) {
      assert.ok(!fs.readFileSync(f, "utf8").includes(secret), path.relative(root, f))
    }
  })
})
