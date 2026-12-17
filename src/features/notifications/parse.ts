export type NotificationTone = "danger" | "warning" | "info" | "success" | "neutral"

export type NotificationItem = {
  kind: string
  title: string
  detail: string
  count: number
  href: string
  tone: NotificationTone
  amount?: number
}

const TONES: NotificationTone[] = ["danger", "warning", "info", "success", "neutral"]
const TONE_ORDER: Record<NotificationTone, number> = { danger: 0, warning: 1, info: 2, success: 3, neutral: 4 }

// Validates the my_notifications() payload: unknown shapes are dropped and
// links must stay inside the app (a single leading slash, no scheme).
export function parseNotifications(raw: unknown): NotificationItem[] {
  const list = (raw as { items?: unknown } | null)?.items
  if (!Array.isArray(list)) return []

  const items: NotificationItem[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue
    const e = entry as Record<string, unknown>
    const count = Number(e.count)
    if (typeof e.kind !== "string" || typeof e.title !== "string" || !Number.isFinite(count) || count <= 0) continue
    const href = typeof e.href === "string" && /^\/(?!\/)[a-z0-9/_-]*$/i.test(e.href) ? e.href : "/dashboard"
    const tone = TONES.includes(e.tone as NotificationTone) ? (e.tone as NotificationTone) : "neutral"
    const amount = Number(e.amount)
    items.push({
      kind: e.kind,
      title: e.title,
      detail: typeof e.detail === "string" ? e.detail : "",
      count,
      href,
      tone,
      ...(e.amount != null && Number.isFinite(amount) ? { amount } : {}),
    })
  }
  return items.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
}
