import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ExportFormat, ExportTable } from "@/components/shared/export-actions"
import { cn } from "@/lib/utils"
import { formatCurrency, formatNumber } from "@/lib/utils/format"

function show(value: unknown, format?: ExportFormat) {
  if (value === null || value === undefined || value === "") return "-"
  if (!format) return String(value)
  const n = Number(value)
  if (format === "currency") return formatCurrency(n)
  if (format === "percent") return `${formatNumber(n)}%`
  return formatNumber(n)
}

/** Renders an ExportTable, so what is exported is exactly what is shown. */
export function ReportTable({
  table,
  caption,
  empty = "Tidak ada data pada periode ini.",
  showTitle = true,
}: {
  table: ExportTable
  caption?: string
  empty?: string
  showTitle?: boolean
}) {
  return (
    <section className="space-y-2 break-inside-avoid">
      {showTitle ? <h2 className="text-base font-semibold">{table.title}</h2> : null}
      {caption ? <p className="text-sm text-muted-foreground">{caption}</p> : null}
      <div className="overflow-x-auto rounded-lg border print:overflow-visible">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              {table.columns.map((c) => (
                <TableHead key={c.key} className={cn(c.format && "text-right")}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={table.columns.length} className="h-24 text-center text-muted-foreground">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              table.rows.map((row, i) => (
                <TableRow key={i} className={cn(row.emphasis && "bg-muted/30 font-semibold")}>
                  {table.columns.map((c, j) => (
                    <TableCell
                      key={c.key}
                      className={cn(
                        c.format && "text-right tabular-nums whitespace-nowrap",
                        j === 0 && typeof row.indent === "number" && row.indent > 0 && "pl-8"
                      )}
                    >
                      {show(row[c.key], c.format)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}
