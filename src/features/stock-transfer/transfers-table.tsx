"use client"

import { ChevronDown, ChevronRight, MoreHorizontal, PackageCheck, Send, XCircle } from "lucide-react"
import { Fragment, useMemo, useState } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatCurrency, formatDate, formatDateTime, formatQuantity } from "@/lib/utils/format"
import { dispatchStockTransfer } from "./actions"
import { CancelTransferDialog } from "./cancel-transfer-dialog"
import { ReceiveTransferDialog } from "./receive-transfer-dialog"
import { TRANSFER_STATUS, type TransferRow, type TransferStatus } from "./types"

type Filter = "all" | TransferStatus
type Dialog = { kind: "receive" | "cancel"; transfer: TransferRow } | null

const PAGE_SIZE = 15

export function TransfersTable({ transfers }: { transfers: TransferRow[] }) {
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState("")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [page, setPage] = useState(0)

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: transfers.length, draft: 0, in_transit: 0, received: 0, cancelled: 0 }
    for (const t of transfers) c[t.status] += 1
    return c
  }, [transfers])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return transfers.filter((t) => {
      if (filter !== "all" && t.status !== filter) return false
      if (!q) return true
      return (
        t.transfer_number.toLowerCase().includes(q) ||
        t.source_name.toLowerCase().includes(q) ||
        t.destination_name.toLowerCase().includes(q) ||
        t.lines.some((l) => l.item_name.toLowerCase().includes(q))
      )
    })
  }, [transfers, filter, query])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount - 1)
  const rows = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={filter}
          onValueChange={(v) => {
            setFilter(v as Filter)
            setPage(0)
          }}
        >
          <TabsList className="flex-wrap">
            {(["all", "in_transit", "draft", "received", "cancelled"] as const).map((key) => (
              <TabsTrigger key={key} value={key}>
                {key === "all" ? "Semua" : TRANSFER_STATUS[key].label}
                <span className="ml-1 text-xs text-muted-foreground">{counts[key]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          placeholder="Cari nomor, lokasi, atau item..."
          className="md:max-w-xs"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>No. Transfer</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Rute</TableHead>
              <TableHead className="text-right">Item</TableHead>
              <TableHead className="text-right">Nilai</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                  {transfers.length === 0
                    ? "Belum ada transfer stok. Klik “Buat Transfer” untuk memindahkan stok antar lokasi."
                    : "Tidak ada transfer yang cocok dengan filter."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((t) => {
                const isOpen = expanded === t.id
                const value = t.status === "draft" ? null : t.lines.reduce((s, l) => s + l.quantity_sent * l.unit_cost, 0)
                const status = TRANSFER_STATUS[t.status]
                return (
                  <Fragment key={t.id}>
                    <TableRow className="cursor-pointer" onClick={() => setExpanded(isOpen ? null : t.id)}>
                      <TableCell>
                        <button
                          type="button"
                          className="text-muted-foreground"
                          aria-label={isOpen ? "Tutup detail" : "Lihat detail"}
                          aria-expanded={isOpen}
                        >
                          {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{t.transfer_number}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDate(t.transfer_date)}</TableCell>
                      <TableCell className="min-w-48">
                        <span className="font-medium">{t.source_name}</span>
                        <span className="text-muted-foreground"> → </span>
                        <span className="font-medium">{t.destination_name}</span>
                      </TableCell>
                      <TableCell className="text-right">{t.lines.length}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {value === null ? <span className="text-muted-foreground">-</span> : formatCurrency(value)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <RowActions transfer={t} onOpen={setDialog} />
                      </TableCell>
                    </TableRow>
                    {isOpen ? (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell />
                        <TableCell colSpan={7} className="py-3">
                          <TransferDetail transfer={t} />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {pageCount > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">
            Halaman {currentPage + 1} dari {pageCount} · {filtered.length} transfer
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
              Sebelumnya
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      ) : null}

      {dialog?.kind === "receive" ? (
        <ReceiveTransferDialog
          key={dialog.transfer.id}
          transfer={dialog.transfer}
          open
          onOpenChange={(open) => !open && setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "cancel" ? (
        <CancelTransferDialog
          key={dialog.transfer.id}
          transfer={dialog.transfer}
          open
          onOpenChange={(open) => !open && setDialog(null)}
        />
      ) : null}
    </div>
  )
}

function RowActions({ transfer, onOpen }: { transfer: TransferRow; onOpen: (d: Dialog) => void }) {
  if (transfer.status === "received" || transfer.status === "cancelled") return null

  return (
    <div className="flex items-center justify-end gap-1">
      {transfer.status === "draft" ? (
        <ConfirmDialog
          trigger={
            <Button size="sm" variant="outline">
              <Send className="size-4" />
              Kirim
            </Button>
          }
          title={`Kirim transfer ${transfer.transfer_number}?`}
          description={`Stok di ${transfer.source_name} akan langsung dikurangi dan tercatat dalam pengiriman sampai diterima di ${transfer.destination_name}.`}
          confirmLabel="Kirim Sekarang"
          onConfirm={async () => {
            const result = await dispatchStockTransfer(transfer.id)
            if (!result.ok) toast.error("Pengiriman gagal", { description: result.error })
            else toast.success(`Transfer ${transfer.transfer_number} dikirim`)
          }}
        />
      ) : (
        <Button size="sm" onClick={() => onOpen({ kind: "receive", transfer })}>
          <PackageCheck className="size-4" />
          Terima
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Aksi lainnya">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onSelect={() => onOpen({ kind: "cancel", transfer })}>
            <XCircle className="size-4" />
            Batalkan Transfer
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function TransferDetail({ transfer }: { transfer: TransferRow }) {
  const showReceived = transfer.status === "received"
  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
        <span>Dibuat oleh: {transfer.requested_by_name ?? "-"}</span>
        <span>Dikirim: {formatDateTime(transfer.dispatched_at)}</span>
        <span>
          Diterima: {formatDateTime(transfer.received_at)}
          {transfer.received_by_name ? ` oleh ${transfer.received_by_name}` : ""}
        </span>
      </div>
      <div className="overflow-x-auto rounded-md border bg-background">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2 text-left font-medium">Item</th>
              <th className="px-3 py-2 text-right font-medium">Dikirim</th>
              {showReceived ? <th className="px-3 py-2 text-right font-medium">Diterima</th> : null}
              {showReceived ? <th className="px-3 py-2 text-right font-medium">Selisih</th> : null}
              <th className="px-3 py-2 text-right font-medium">HPP / unit</th>
            </tr>
          </thead>
          <tbody>
            {transfer.lines.map((line) => {
              const diff = (line.quantity_received ?? line.quantity_sent) - line.quantity_sent
              return (
                <tr key={line.id} className="border-b last:border-0">
                  <td className="px-3 py-2">
                    {line.item_name}
                    {line.notes ? <p className="text-xs text-muted-foreground">{line.notes}</p> : null}
                  </td>
                  <td className="px-3 py-2 text-right">{formatQuantity(line.quantity_sent, line.unit)}</td>
                  {showReceived ? (
                    <td className="px-3 py-2 text-right">{formatQuantity(line.quantity_received, line.unit)}</td>
                  ) : null}
                  {showReceived ? (
                    <td className={diff < 0 ? "px-3 py-2 text-right text-destructive" : "px-3 py-2 text-right"}>
                      {diff === 0 ? "-" : formatQuantity(diff, line.unit)}
                    </td>
                  ) : null}
                  <td className="px-3 py-2 text-right">
                    {transfer.status === "draft" ? "-" : formatCurrency(line.unit_cost)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {transfer.notes ? <p className="whitespace-pre-line text-muted-foreground">Catatan: {transfer.notes}</p> : null}
      {transfer.cancel_reason ? (
        <p className="text-destructive">Alasan pembatalan: {transfer.cancel_reason}</p>
      ) : null}
    </div>
  )
}
