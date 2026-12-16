"use client"

import { ChevronRight, ReceiptText } from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { useState } from "react"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { ORDER_TYPE_LABELS, PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import type { OrderType } from "@/stores/pos-cart-store"
import { SALE_STATUS, type SaleStatus } from "./constants"
import { SaleDetailSheet } from "./sale-detail-sheet"

export type SaleRow = {
  id: string
  invoiceNumber: string
  soldAt: string
  outletName: string
  cashierName: string
  orderType: OrderType
  tableNumber: string | null
  itemCount: number
  grandTotal: number
  status: SaleStatus
  paymentMethods: (keyof typeof PAYMENT_TYPE_LABELS)[]
}

export function SalesHistoryTable({
  rows,
  page,
  pageCount,
  total,
  showOutlet,
  canApprove,
}: {
  canApprove: boolean
  rows: SaleRow[]
  page: number
  pageCount: number
  total: number
  showOutlet: boolean
}) {
  const [selected, setSelected] = useState<SaleRow | null>(null)
  const pathname = usePathname()
  const params = useSearchParams()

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
              <TableHead>No. Invoice</TableHead>
              <TableHead>Waktu</TableHead>
              {showOutlet ? <TableHead>Outlet</TableHead> : null}
              <TableHead>Kasir</TableHead>
              <TableHead>Tipe</TableHead>
              <TableHead>Pembayaran</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={showOutlet ? 9 : 8} className="h-40 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <ReceiptText className="size-8" aria-hidden />
                    Tidak ada transaksi pada periode dan filter ini.
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((sale) => {
                const status = SALE_STATUS[sale.status]
                return (
                  <TableRow
                    key={sale.id}
                    className="cursor-pointer"
                    tabIndex={0}
                    onClick={() => setSelected(sale)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault()
                        setSelected(sale)
                      }
                    }}
                    aria-label={`Lihat detail ${sale.invoiceNumber}`}
                  >
                    <TableCell className="font-mono text-xs">{sale.invoiceNumber}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDateTime(sale.soldAt)}</TableCell>
                    {showOutlet ? <TableCell className="whitespace-nowrap">{sale.outletName}</TableCell> : null}
                    <TableCell className="whitespace-nowrap">{sale.cashierName}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {ORDER_TYPE_LABELS[sale.orderType]}
                      {sale.tableNumber ? <span className="text-muted-foreground"> · {sale.tableNumber}</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {sale.paymentMethods.map((m) => PAYMENT_TYPE_LABELS[m] ?? m).join(", ") || "-"}
                    </TableCell>
                    <TableCell className="text-right font-medium whitespace-nowrap">
                      {formatCurrency(sale.grandTotal)}
                      <p className="text-xs font-normal text-muted-foreground">{sale.itemCount} item</p>
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                    </TableCell>
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Halaman {page} dari {pageCount} · {total} transaksi
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={pageHref(page - 1)} scroll={false}>
                  Sebelumnya
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                Sebelumnya
              </Button>
            )}
            {page < pageCount ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={pageHref(page + 1)} scroll={false}>
                  Berikutnya
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                Berikutnya
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <SaleDetailSheet
        saleId={selected?.id ?? null}
        invoiceNumber={selected?.invoiceNumber ?? null}
        canApprove={canApprove}
        onClose={() => setSelected(null)}
      />
    </div>
  )
}
