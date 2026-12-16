"use client"

import { Clock } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useState } from "react"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { CloseShiftDialog, diffClass, formatDiff } from "./close-shift-dialog"

export type ShiftRow = {
  id: string
  outletName: string
  cashierName: string
  openedAt: string
  closedAt: string | null
  status: "open" | "closed"
  openingCash: number
  transactions: number | null
  grossSales: number | null
  expectedCash: number | null
  closingCash: number | null
  difference: number | null
  notes: string | null
  canClose: boolean
}

export function ShiftsTable({
  rows,
  page,
  pageCount,
  total,
  showOutlet,
}: {
  rows: ShiftRow[]
  page: number
  pageCount: number
  total: number
  showOutlet: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [closing, setClosing] = useState<ShiftRow | null>(null)
  const cols = showOutlet ? 9 : 8

  const pageHref = (target: number) => {
    const next = new URLSearchParams(params.toString())
    if (target <= 1) next.delete("page")
    else next.set("page", String(target))
    return `${pathname}?${next.toString()}`
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Dibuka</TableHead>
              {showOutlet ? <TableHead>Outlet</TableHead> : null}
              <TableHead>Kasir</TableHead>
              <TableHead className="text-right">Modal</TableHead>
              <TableHead className="text-right">Penjualan</TableHead>
              <TableHead className="text-right">Kas Sistem</TableHead>
              <TableHead className="text-right">Kas Dihitung</TableHead>
              <TableHead className="text-right">Selisih</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="h-40 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Clock className="size-8" aria-hidden />
                    Tidak ada shift pada periode dan filter ini.
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(s.openedAt)}
                    {s.closedAt ? (
                      <p className="text-xs text-muted-foreground">s/d {formatDateTime(s.closedAt)}</p>
                    ) : null}
                  </TableCell>
                  {showOutlet ? <TableCell className="whitespace-nowrap">{s.outletName}</TableCell> : null}
                  <TableCell className="whitespace-nowrap">{s.cashierName}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCurrency(s.openingCash)}</TableCell>
                  <TableCell className="text-right tabular-nums whitespace-nowrap">
                    {s.grossSales === null ? "-" : formatCurrency(s.grossSales)}
                    {s.transactions !== null ? (
                      <p className="text-xs text-muted-foreground">{s.transactions} transaksi</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.expectedCash === null ? "-" : formatCurrency(s.expectedCash)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.closingCash === null ? "-" : formatCurrency(s.closingCash)}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {s.difference === null ? (
                      "-"
                    ) : (
                      <span className={cn("tabular-nums", diffClass(s.difference))}>{formatDiff(s.difference)}</span>
                    )}
                    {s.notes ? (
                      <p className="max-w-48 truncate text-xs text-muted-foreground" title={s.notes}>
                        {s.notes}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {s.status === "open" ? (
                      <div className="flex items-center gap-2">
                        <StatusBadge tone="info">Terbuka</StatusBadge>
                        {s.canClose ? (
                          <Button size="sm" variant="outline" onClick={() => setClosing(s)}>
                            Tutup
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <StatusBadge tone="neutral">Ditutup</StatusBadge>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Halaman {page} dari {pageCount} · {total} shift
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
              {page > 1 ? <Link href={pageHref(page - 1)} scroll={false}>Sebelumnya</Link> : <span>Sebelumnya</span>}
            </Button>
            <Button variant="outline" size="sm" asChild={page < pageCount} disabled={page >= pageCount}>
              {page < pageCount ? (
                <Link href={pageHref(page + 1)} scroll={false}>
                  Berikutnya
                </Link>
              ) : (
                <span>Berikutnya</span>
              )}
            </Button>
          </div>
        </div>
      ) : null}

      {closing ? (
        <CloseShiftDialog
          shiftId={closing.id}
          open
          onOpenChange={(open) => !open && setClosing(null)}
          subtitle={`${closing.cashierName} · ${closing.outletName}`}
          onClosed={() => router.refresh()}
        />
      ) : null}
    </div>
  )
}
