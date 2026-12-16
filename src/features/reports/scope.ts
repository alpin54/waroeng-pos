import "server-only"

import type { createClient } from "@/lib/supabase/server"
import type { SessionUser } from "@/types/auth"
import { parseDayRange, rangeLength, type DayRange } from "@/lib/utils/date-range"

const NO_OUTLET = "00000000-0000-0000-0000-000000000000"

type Supabase = Awaited<ReturnType<typeof createClient>>

/** Sales outlets the user may report on, and the parsed period + outlet filter. */
export async function resolveReportScope(
  supabase: Supabase,
  session: SessionUser,
  params: { from?: string; to?: string; outlet?: string },
  defaultRange?: DayRange
) {
  let query = supabase
    .from("outlets")
    .select("id, name")
    .eq("is_central_warehouse", false)
    .order("is_active", { ascending: false })
    .order("code")
  if (session.profile.role !== "owner") {
    query = query.in("id", session.outletIds.length ? session.outletIds : [NO_OUTLET])
  }
  const { data } = await query
  const outlets = (data ?? []) as { id: string; name: string }[]

  const range =
    params.from || params.to || !defaultRange ? parseDayRange(params.from, params.to) : defaultRange
  const outlet = outlets.some((o) => o.id === params.outlet) ? params.outlet! : null
  const granularity: "day" | "month" = rangeLength(range) <= 62 ? "day" : "month"
  const allLabel = session.profile.role === "owner" ? "Semua outlet" : "Semua outlet saya"

  return { outlets, range, outlet, granularity, allLabel }
}

const DAY = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" })
const MONTH = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" })

/** Label for a report bucket (YYYY-MM-DD). */
export function bucketLabel(bucket: string, granularity: "day" | "month") {
  const d = new Date(`${bucket}T00:00:00Z`)
  return granularity === "day" ? DAY.format(d) : MONTH.format(d)
}
