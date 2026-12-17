/**
 * Where to send the user after signing in. Only same-site paths are allowed:
 * a crafted link such as /login?redirect=https://example.com (or //example.com,
 * /\example.com) must not take staff to another site after they log in.
 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/dashboard") {
  if (!value) return fallback
  let path: string
  try {
    path = decodeURIComponent(value).trim()
  } catch {
    return fallback
  }
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return fallback
  // Control characters (tab, newline) are stripped by browsers and can turn
  // "/\t/example.com" into "//example.com".
  if (/[\u0000-\u001f\u007f]/.test(path)) return fallback
  // Resolve against a dummy origin: anything that leaves it is rejected.
  const url = new URL(path, "http://app.invalid")
  if (url.origin !== "http://app.invalid") return fallback
  if (url.pathname === "/login") return fallback
  return url.pathname + url.search + url.hash
}
