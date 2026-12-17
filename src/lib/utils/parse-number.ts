/**
 * Parses a number typed by an operator, Indonesian style or not:
 *   "6.500" -> 6500 (dot groups of three = thousands)
 *   "1.250.000,50" -> 1250000.5 (comma = decimal)
 *   "13,5" -> 13.5, "13.5" -> 13.5, "0.125" -> 0.125
 * Returns null for empty input and NaN for anything unparseable.
 */
export function parseIdNumber(input: string): number | null {
  const v = input.trim().replace(/\s/g, "")
  if (v === "") return null
  if (v.includes(",")) return Number(v.replace(/\./g, "").replace(",", "."))
  if (/^\d{1,3}(\.\d{3})+$/.test(v) && !/^0\./.test(v)) return Number(v.replace(/\./g, ""))
  return Number(v)
}
