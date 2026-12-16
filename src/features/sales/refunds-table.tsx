"use client"

import { Undo2 } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"

import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import type { PaymentType } from "./actions"
import { REFUND_KIND_LABEL, REFUND_STATUS, type RefundKind, type RefundStatus } from "./constants"
import { RefundDecision } from "./refund-decision"

export type RefundRow = {
  id: string
  refundNumber: string
  invoiceNumber: string
  outletName: string
  kind: RefundKind
  status: RefundStatus
  method: PaymentType
  reason: string
  amount: number
  requestedBy: string
  createdAt: string
  decidedBy: string | null
  decidedAt: string | null
  rejectionReason: string | null
}

const ALL = "all"

export function RefundFilters({
  outlets,
  outlet,
  status,
}: {
  outlets: { id: string; name: string }[]
  outlet: string | null
  status: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [isPending, startTransition] = useTransition()

  function apply(key: string, value: string) {
    const next = new URLSearchParams(params.toString())
    next.set(key, value)
    next.delete("page")
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  return (
    <div className={cn("flex flex-wrap gap-2 transition-opacity", isPending && "opacity-60")} aria-busy={isPending}>
      <Select value={status} onValueChange={(v) => apply("status", v)}>
        <SelectTrigger className="w-52" aria-label="Status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="pending">Menunggu persetujuan</SelectItem>
          <SelectItem value="approved">Disetujui</SelectItem>
          <SelectItem value="rejected">Ditolak</SelectItem>
          <SelectItem value={ALL}>Semua status</SelectItem>
        </SelectContent>
      </Select>
      {outlets.length > 1 ? (
        <Select value={outlet ?? ALL} onValueChange={(v) => apply("outlet", v)}>
          <SelectTrigger className="w-48" aria-label="Outlet">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua outlet</SelectItem>
            {outlets.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                {o.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  )
}

export function RefundsTable({
  rows,
  canApprove,
  showOutlet,
  page,
  pageCount,
  total,
}: {
  rows: RefundRow[]
  canApprove: boolean
  showOutlet: boolean
  page: number
  pageCount: number
  total: number
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const cols = showOutlet ? 8 : 7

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
              <TableHead>Pengajuan</TableHead>
              <TableHead>Transaksi</TableHead>
              {showOutlet ? <TableHead>Outlet</TableHead> : null}
              <TableHead>Diajukan</TableHead>
              <TableHead>Alasan</TableHead>
              <TableHead className="text-right">Jumlah</TableHead>
              <TableHead>Status</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={cols} className="h-40 text-center">
                  <div className="flex flex-col items-center gap-2 text-muted-foreground">
                    <Undo2 className="size-8" aria-hidden />
                    Tidak ada pengajuan refund atau void.
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">
                    <p className="font-mono text-xs">{r.refundNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {REFUND_KIND_LABEL[r.kind]} · {PAYMENT_TYPE_LABELS[r.method]}
                    </p>
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">{r.invoiceNumber}</TableCell>
                  {showOutlet ? <TableCell className="whitespace-nowrap">{r.outletName}</TableCell> : null}
                  <TableCell className="whitespace-nowrap">
                    {r.requestedBy}
                    <p className="text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</p>
                  </TableCell>
                  <TableCell className="max-w-64">
                    <p className="line-clamp-2">{r.reason}</p>
                    {r.rejectionReason ? (
                      <p className="text-xs text-muted-foreground">Ditolak: {r.rejectionReason}</p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right font-medium whitespace-nowrap tabular-nums">
                    {formatCurrency(r.amount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <StatusBadge tone={REFUND_STATUS[r.status].tone}>{REFUND_STATUS[r.status].label}</StatusBadge>
                    {r.decidedBy ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.decidedBy}, {formatDateTime(r.decidedAt)}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {r.status === "pending" && canApprove ? (
                      <RefundDecision
                        refundId={r.id}
                        refundNumber={r.refundNumber}
                        amount={r.amount}
                        methodLabel={PAYMENT_TYPE_LABELS[r.method]}
                        onDone={() => router.refresh()}
                      />
                    ) : null}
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
            Halaman {page} dari {pageCount} · {total} pengajuan
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
              {page > 1 ? <Link href={pageHref(page - 1)} scroll={false}>Sebelumnya</Link> : <span>Sebelumnya</span>}
            </Button>
            <Button variant="outline" size="sm" asChild={page < pageCount} disabled={page >= pageCount}>
              {page < pageCount ? <Link href={pageHref(page + 1)} scroll={false}>Berikutnya</Link> : <span>Berikutnya</span>}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
