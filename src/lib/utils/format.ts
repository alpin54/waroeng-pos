const LOCALE = "id-ID"
const TIMEZONE = "Asia/Jakarta"

const currencyFormatter = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "IDR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const numberFormatter = new Intl.NumberFormat(LOCALE)

const dateFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIMEZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
})

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIMEZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

export function formatCurrency(value: number | string | null | undefined) {
  if (value === null || value === undefined) return "-"
  const num = typeof value === "string" ? Number(value) : value
  if (Number.isNaN(num)) return "-"
  return currencyFormatter.format(num)
}

export function formatNumber(value: number | string | null | undefined) {
  if (value === null || value === undefined) return "-"
  const num = typeof value === "string" ? Number(value) : value
  if (Number.isNaN(num)) return "-"
  return numberFormatter.format(num)
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "-"
  return dateFormatter.format(new Date(value))
}

export function formatDateTime(value: string | Date | null | undefined) {
  if (!value) return "-"
  return dateTimeFormatter.format(new Date(value))
}

const isoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
})

/** Today's date (YYYY-MM-DD) in the business timezone, not the browser's. */
export function todayInJakarta() {
  return isoDateFormatter.format(new Date())
}

/** Quantity with up to 3 decimals, Indonesian separators. */
export function formatQuantity(value: number | string | null | undefined, unit?: string) {
  if (value === null || value === undefined) return "-"
  const num = typeof value === "string" ? Number(value) : value
  if (Number.isNaN(num)) return "-"
  const text = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 3 }).format(num)
  return unit ? `${text} ${unit}` : text
}
