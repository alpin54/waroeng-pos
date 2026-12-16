// Date ranges are expressed as Jakarta calendar days (YYYY-MM-DD) and
// converted to absolute instants for querying timestamptz columns.

const JAKARTA_OFFSET = "+07:00"
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export type DayRange = { from: string; to: string }

/** YYYY-MM-DD for "now" shifted by `days`, in Asia/Jakarta. */
export function jakartaDay(days = 0, base = new Date()) {
  const shifted = new Date(base.getTime() + days * 86_400_000)
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(shifted)
}

export function isIsoDay(value: string | undefined | null): value is string {
  if (!value || !ISO_DAY.test(value)) return false
  return !Number.isNaN(new Date(`${value}T00:00:00${JAKARTA_OFFSET}`).getTime())
}

/** Inclusive Jakarta days -> [start, end) instants as ISO strings. */
export function dayRangeToInstants({ from, to }: DayRange) {
  const start = new Date(`${from}T00:00:00${JAKARTA_OFFSET}`)
  const end = new Date(new Date(`${to}T00:00:00${JAKARTA_OFFSET}`).getTime() + 86_400_000)
  return { start: start.toISOString(), end: end.toISOString() }
}

/** Parses ?from=&to= with sane defaults (today) and ordering. */
export function parseDayRange(from?: string, to?: string): DayRange {
  const today = jakartaDay()
  const f = isIsoDay(from) ? from : today
  const t = isIsoDay(to) ? to : f
  return f <= t ? { from: f, to: t } : { from: t, to: f }
}

export function rangePresets(): { label: string; range: DayRange }[] {
  const today = jakartaDay()
  const monthStart = `${today.slice(0, 8)}01`
  return [
    { label: "Hari ini", range: { from: today, to: today } },
    { label: "Kemarin", range: { from: jakartaDay(-1), to: jakartaDay(-1) } },
    { label: "7 hari", range: { from: jakartaDay(-6), to: today } },
    { label: "Bulan ini", range: { from: monthStart, to: today } },
  ]
}

/** Presets for the dashboard and reports (weeks start on Monday). */
export function reportPresets(): { label: string; range: DayRange }[] {
  const today = jakartaDay()
  // Weekday of the Jakarta calendar date (0 = Sunday).
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  const sinceMonday = (weekday + 6) % 7
  return [
    { label: "Hari ini", range: { from: today, to: today } },
    { label: "Kemarin", range: { from: jakartaDay(-1), to: jakartaDay(-1) } },
    { label: "Minggu ini", range: { from: jakartaDay(-sinceMonday), to: today } },
    { label: "Bulan ini", range: { from: `${today.slice(0, 8)}01`, to: today } },
    { label: "Tahun ini", range: { from: `${today.slice(0, 5)}01-01`, to: today } },
  ]
}

/** Number of days in an inclusive range. */
export function rangeLength({ from, to }: DayRange) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}
