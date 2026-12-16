"use client"

import { Download, FileSpreadsheet, FileText, Loader2, Printer } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export type ExportFormat = "currency" | "number" | "percent"
export type ExportColumn = { key: string; label: string; format?: ExportFormat }
export type ExportRow = Record<string, string | number | boolean | null | undefined>
/** A row with `emphasis` is rendered bold (totals, subtotals). */
export type ExportTable = {
  title: string
  columns: ExportColumn[]
  rows: (ExportRow & { emphasis?: boolean })[]
}

const idNumber = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 })
const idCurrency = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 })

function display(value: ExportRow[string], format?: ExportFormat) {
  if (value === null || value === undefined || value === "") return ""
  if (!format) return String(value)
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  if (format === "currency") return idCurrency.format(n)
  if (format === "percent") return `${idNumber.format(n)}%`
  return idNumber.format(n)
}

function safeName(name: string) {
  return name.replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase()
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function toCsv(tables: ExportTable[], subtitle: string) {
  // Semicolon-separated with a BOM: opens correctly in Excel with Indonesian
  // regional settings. Numbers are written raw (no thousand separators).
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v)
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines: string[] = [cell(subtitle), ""]
  for (const t of tables) {
    lines.push(cell(t.title))
    lines.push(t.columns.map((c) => cell(c.label)).join(";"))
    for (const row of t.rows) {
      lines.push(
        t.columns
          .map((c) => {
            const v = row[c.key]
            return cell(c.format && v !== null && v !== undefined && v !== "" ? Number(v) : v)
          })
          .join(";")
      )
    }
    lines.push("")
  }
  return new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" })
}

async function toXlsx(tables: ExportTable[], title: string, subtitle: string) {
  // The browser bundle: the Node entry pulls in unzipper, which references
  // an optional AWS SDK that the bundler cannot resolve.
  const mod = (await import("exceljs/dist/exceljs.min.js")) as unknown as { default?: typeof import("exceljs") }
  const ExcelJS = (mod.default ?? mod) as typeof import("exceljs")
  const wb = new ExcelJS.Workbook()
  wb.created = new Date()
  const used = new Set<string>()
  for (const t of tables) {
    let name = t.title.replace(/[\\/?*[\]:]/g, "").slice(0, 31) || "Laporan"
    for (let i = 2; used.has(name); i++) name = `${name.slice(0, 28)} ${i}`
    used.add(name)
    const ws = wb.addWorksheet(name)
    ws.addRow([title]).font = { bold: true, size: 14 }
    ws.addRow([subtitle]).font = { color: { argb: "FF64748B" } }
    ws.addRow([])
    const header = ws.addRow(t.columns.map((c) => c.label))
    header.font = { bold: true }
    header.eachCell((c) => {
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } }
      c.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } } }
    })
    for (const row of t.rows) {
      const r = ws.addRow(
        t.columns.map((c) => {
          const v = row[c.key]
          if (v === null || v === undefined || v === "") return null
          return c.format ? (c.format === "percent" ? Number(v) / 100 : Number(v)) : v
        })
      )
      if (row.emphasis) r.font = { bold: true }
    }
    t.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1)
      if (c.format === "currency") col.numFmt = '"Rp"#,##0;-"Rp"#,##0'
      else if (c.format === "number") col.numFmt = "#,##0.##"
      else if (c.format === "percent") col.numFmt = "0.0%"
      const width = Math.max(
        c.label.length,
        ...t.rows.map((r) => display(r[c.key], c.format).length)
      )
      col.width = Math.min(Math.max(width + 2, 10), 48)
      if (c.format) col.alignment = { horizontal: "right" }
    })
    ws.views = [{ state: "frozen", ySplit: 4 }]
  }
  const buffer = await wb.xlsx.writeBuffer()
  return new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
}

async function toPdf(tables: ExportTable[], title: string, subtitle: string) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")])
  const wide = tables.some((t) => t.columns.length > 5)
  const doc = new jsPDF({ orientation: wide ? "landscape" : "portrait", unit: "pt", format: "a4" })
  doc.setFontSize(14)
  doc.text(title, 40, 40)
  doc.setFontSize(9)
  doc.setTextColor(100)
  doc.text(subtitle, 40, 56)
  let y = 76
  for (const t of tables) {
    doc.setFontSize(11)
    doc.setTextColor(15)
    doc.text(t.title, 40, y)
    autoTable(doc, {
      startY: y + 6,
      head: [t.columns.map((c) => c.label)],
      body: t.rows.map((r) => t.columns.map((c) => display(r[c.key], c.format))),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
      columnStyles: Object.fromEntries(
        t.columns.map((c, i) => [i, c.format ? { halign: "right" as const } : {}])
      ),
      didParseCell: (data) => {
        if (data.section === "body" && t.rows[data.row.index]?.emphasis) data.cell.styles.fontStyle = "bold"
      },
      margin: { left: 40, right: 40 },
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 28
  }
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFontSize(8)
    doc.setTextColor(120)
    doc.text(`Halaman ${i} dari ${pages}`, doc.internal.pageSize.getWidth() - 40, doc.internal.pageSize.getHeight() - 20, {
      align: "right",
    })
  }
  return doc.output("blob")
}

/** Export menu (Excel, PDF, CSV, print) for the tables shown on a report page. */
export function ExportActions({
  filename,
  title,
  subtitle,
  tables,
}: {
  filename: string
  title: string
  subtitle: string
  tables: ExportTable[]
}) {
  const [busy, setBusy] = useState(false)
  const empty = tables.every((t) => t.rows.length === 0)
  const base = safeName(filename)

  async function run(kind: "xlsx" | "pdf" | "csv") {
    setBusy(true)
    try {
      const blob =
        kind === "csv"
          ? toCsv(tables, `${title} · ${subtitle}`)
          : kind === "xlsx"
            ? await toXlsx(tables, title, subtitle)
            : await toPdf(tables, title, subtitle)
      download(blob, `${base}.${kind}`)
    } catch (error) {
      console.error(error)
      toast.error("Ekspor gagal", { description: "Coba lagi, atau gunakan format lain." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={busy || empty} className="print:hidden">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          Ekspor
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void run("xlsx")}>
          <FileSpreadsheet className="size-4" />
          Excel (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("pdf")}>
          <FileText className="size-4" />
          PDF
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("csv")}>
          <FileText className="size-4" />
          CSV
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => window.print()}>
          <Printer className="size-4" />
          Cetak
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
