"use client"

import { Check, ChevronDown, Loader2, X } from "lucide-react"
import { Fragment, useState, useTransition } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { StatusBadge } from "@/components/shared/status-badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDate, formatDateTime, formatQuantity } from "@/lib/utils/format"
import { approveStockOpname, rejectStockOpname } from "./actions"
import { OPNAME_STATUS, type OpnameStatus } from "./types"

export type OpnameRow = {
  id: string
  number: string
  date: string
  status: OpnameStatus
  location: string
  notes: string | null
  created_by: string | null
  created_at: string
  decided_by: string | null
  decided_at: string | null
  rejection_reason: string | null
  lines: {
    id: string
    item: string
    unit: string
    system: number
    actual: number
    difference: number
    value: number
    reason: string | null
  }[]
}

export function OpnameList({ rows }: { rows: OpnameRow[] }) {
  const [expanded, setExpanded] = useState<string | null>(rows.find((r) => r.status === "submitted")?.id ?? null)

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="w-0" />
            <TableHead>Nomor</TableHead>
            <TableHead>Tanggal</TableHead>
            <TableHead>Lokasi</TableHead>
            <TableHead className="text-right">Item</TableHead>
            <TableHead className="text-right">Selisih</TableHead>
            <TableHead className="text-right">Nilai selisih</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-0" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={9} className="h-24 text-center text-muted-foreground">
                Belum ada stok opname.
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r) => {
              const open = expanded === r.id
              const diffLines = r.lines.filter((l) => l.difference !== 0)
              const value = r.lines.reduce((s, l) => s + l.value, 0)
              const status = OPNAME_STATUS[r.status]
              return (
                <Fragment key={r.id}>
                  <TableRow className={cn(open && "border-b-0 bg-muted/30")}>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-expanded={open}
                        aria-label={open ? `Tutup rincian ${r.number}` : `Lihat rincian ${r.number}`}
                        onClick={() => setExpanded(open ? null : r.id)}
                      >
                        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
                      </Button>
                    </TableCell>
                    <TableCell className="font-medium whitespace-nowrap">{r.number}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDate(r.date)}</TableCell>
                    <TableCell className="whitespace-nowrap">{r.location}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.lines.length}</TableCell>
                    <TableCell className="text-right tabular-nums">{diffLines.length}</TableCell>
                    <TableCell
                      className={cn("text-right tabular-nums whitespace-nowrap", value < 0 && "text-destructive")}
                    >
                      {formatCurrency(value)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                    </TableCell>
                    <TableCell>{r.status === "submitted" ? <DecisionButtons row={r} value={value} /> : null}</TableCell>
                  </TableRow>
                  {open ? (
                    <TableRow className="bg-muted/30 hover:bg-muted/30">
                      <TableCell />
                      <TableCell colSpan={8} className="pb-4">
                        <OpnameDetail row={r} />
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
  )
}

function OpnameDetail({ row }: { row: OpnameRow }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        Diajukan {row.created_by ?? "-"} · {formatDateTime(row.created_at)}
        {row.decided_at
          ? ` · ${row.status === "approved" ? "Disetujui" : "Ditolak"} ${row.decided_by ?? "-"} · ${formatDateTime(row.decided_at)}`
          : ""}
      </p>
      {row.rejection_reason ? <p className="text-sm">Alasan penolakan: {row.rejection_reason}</p> : null}
      {row.notes ? <p className="text-sm">Catatan: {row.notes}</p> : null}
      <div className="overflow-x-auto rounded-md border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Sistem</TableHead>
              <TableHead className="text-right">Fisik</TableHead>
              <TableHead className="text-right">Selisih</TableHead>
              <TableHead className="text-right">Nilai</TableHead>
              <TableHead>Alasan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {row.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="font-medium">{l.item}</TableCell>
                <TableCell className="text-right tabular-nums whitespace-nowrap">{formatQuantity(l.system, l.unit)}</TableCell>
                <TableCell className="text-right tabular-nums whitespace-nowrap">{formatQuantity(l.actual, l.unit)}</TableCell>
                <TableCell
                  className={cn(
                    "text-right tabular-nums whitespace-nowrap",
                    l.difference < 0 && "text-destructive",
                    l.difference > 0 && "text-green-700 dark:text-green-400"
                  )}
                >
                  {l.difference > 0 ? "+" : ""}
                  {formatQuantity(l.difference, l.unit)}
                </TableCell>
                <TableCell className="text-right tabular-nums whitespace-nowrap">{formatCurrency(l.value)}</TableCell>
                <TableCell className="text-muted-foreground">{l.reason ?? "-"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {row.status === "submitted" ? (
        <p className="text-xs text-muted-foreground">
          Nilai selisih kurang dihitung ulang dengan HPP rata-rata saat disetujui.
        </p>
      ) : null}
    </div>
  )
}

function DecisionButtons({ row, value }: { row: OpnameRow; value: number }) {
  const [rejectOpen, setRejectOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const diffCount = row.lines.filter((l) => l.difference !== 0).length

  function reject() {
    setError(null)
    if (reason.trim().length < 3) return setError("Alasan penolakan minimal 3 karakter")
    startTransition(async () => {
      const result = await rejectStockOpname({ opname_id: row.id, reason })
      if (!result.ok) return setError(result.error)
      toast.success(`Stok opname ${row.number} ditolak`)
      setRejectOpen(false)
    })
  }

  return (
    <div className="flex justify-end gap-1">
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="outline">
            <Check className="size-4" aria-hidden />
            Setujui
          </Button>
        }
        title={`Setujui ${row.number}?`}
        description={
          diffCount === 0
            ? "Tidak ada selisih. Opname dicatat tanpa mengubah stok."
            : `${diffCount} item akan disesuaikan di ${row.location} (perkiraan ${formatCurrency(value)}). Tindakan ini tidak bisa dibatalkan; koreksi berikutnya lewat opname baru.`
        }
        confirmLabel="Setujui"
        onConfirm={async () => {
          const result = await approveStockOpname(row.id)
          if (!result.ok) {
            toast.error(result.error)
            return
          }
          toast.success(`Stok opname ${row.number} disetujui`, {
            description: result.data.movements ? `${result.data.movements} penyesuaian stok dicatat.` : undefined,
          })
        }}
      />
      <Button size="sm" variant="ghost" onClick={() => setRejectOpen(true)}>
        <X className="size-4" aria-hidden />
        Tolak
      </Button>
      <Dialog open={rejectOpen} onOpenChange={(o) => !isPending && setRejectOpen(o)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Tolak {row.number}</DialogTitle>
            <DialogDescription>Stok tidak berubah. Buat opname baru jika perlu hitung ulang.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor={`reject-${row.id}`}>Alasan</Label>
            <Textarea
              id={`reject-${row.id}`}
              rows={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              autoFocus
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button variant="outline" disabled={isPending} onClick={() => setRejectOpen(false)}>
              Batal
            </Button>
            <Button variant="destructive" disabled={isPending} onClick={reject}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Tolak Opname
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
