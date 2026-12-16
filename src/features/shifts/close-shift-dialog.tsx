"use client"

import { CheckCircle2, Loader2 } from "lucide-react"
import { useEffect, useState, useTransition } from "react"

import { CurrencyInput } from "@/components/shared/currency-input"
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
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { closeShift, loadShiftSummary } from "./actions"
import type { CloseShiftResult, ShiftFigures } from "./types"

export function CloseShiftDialog({
  shiftId,
  open,
  onOpenChange,
  onClosed,
  subtitle,
}: {
  shiftId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called after the shift was closed and the user dismissed the result. */
  onClosed: () => void
  subtitle?: string
}) {
  const [figures, setFigures] = useState<{ id: string; data: ShiftFigures } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cash, setCash] = useState("")
  const [notes, setNotes] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CloseShiftResult | null>(null)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void loadShiftSummary(shiftId).then((r) => {
      if (cancelled) return
      if (r.ok) {
        setFigures({ id: shiftId, data: r.data })
        setLoadError(null)
      } else {
        setLoadError(r.error)
      }
    })
    return () => {
      cancelled = true
    }
  }, [open, shiftId])

  const summary = figures?.id === shiftId ? figures.data : null
  const expected = summary?.expected_cash
  const diff = expected !== undefined && cash !== "" ? Number(cash) - expected : null

  function reset() {
    setCash("")
    setNotes("")
    setError(null)
    setResult(null)
  }

  function handleOpenChange(next: boolean) {
    if (isPending) return
    if (!next) {
      const closed = result !== null
      reset()
      onOpenChange(false)
      if (closed) onClosed()
      return
    }
    onOpenChange(true)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (isPending) return
    if (cash === "") {
      setError("Isi jumlah uang tunai hasil hitung di laci.")
      return
    }
    setError(null)
    startTransition(async () => {
      const r = await closeShift({ shiftId, closingCash: Number(cash), notes })
      if (!r.ok) {
        setError(r.error)
        return
      }
      setResult(r.data)
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        {result ? (
          <>
            <DialogHeader>
              <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-green-600/10 text-green-700 dark:text-green-400">
                <CheckCircle2 className="size-5" aria-hidden />
              </div>
              <DialogTitle>Shift ditutup</DialogTitle>
              <DialogDescription>Rekonsiliasi kas tersimpan dan tidak dapat diubah.</DialogDescription>
            </DialogHeader>
            <dl className="space-y-2 rounded-lg border p-4 text-sm">
              <Row label="Transaksi" value={String(result.transactions)} />
              <Row label="Total Penjualan" value={formatCurrency(result.gross_sales)} />
              <Row label="Kas Menurut Sistem" value={formatCurrency(result.expected_cash)} />
              <Row label="Kas Dihitung" value={formatCurrency(result.closing_cash)} />
              <Row
                label="Selisih"
                value={formatDiff(result.cash_difference)}
                className={diffClass(result.cash_difference)}
                strong
              />
            </dl>
            <DialogFooter>
              <Button className="w-full sm:w-auto" onClick={() => handleOpenChange(false)}>
                Selesai
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>Tutup Shift</DialogTitle>
              <DialogDescription>
                {subtitle ? `${subtitle}. ` : ""}Hitung seluruh uang tunai di laci, termasuk modal awal.
              </DialogDescription>
            </DialogHeader>

            {loadError ? (
              <p className="text-sm text-destructive">{loadError}</p>
            ) : !summary ? (
              <div className="space-y-2">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ) : (
              <dl className="space-y-2 rounded-lg border p-4 text-sm">
                <Row label="Dibuka" value={formatDateTime(summary.opened_at)} />
                <Row label="Modal Awal" value={formatCurrency(summary.opening_cash)} />
                <Row label="Transaksi" value={String(summary.transactions)} />
                <Row label="Total Penjualan" value={formatCurrency(summary.gross_sales)} />
                {Object.entries(summary.by_payment_method).map(([m, v]) => (
                  <Row
                    key={m}
                    label={`· ${PAYMENT_TYPE_LABELS[m as keyof typeof PAYMENT_TYPE_LABELS] ?? m}`}
                    value={formatCurrency(v)}
                    muted
                  />
                ))}
                {expected !== undefined ? (
                  <>
                    {summary.cash_refunds ? <Row label="Refund Tunai" value={`− ${formatCurrency(summary.cash_refunds)}`} /> : null}
                    <Row label="Kas Menurut Sistem" value={formatCurrency(expected)} strong />
                  </>
                ) : null}
              </dl>
            )}

            <div className="space-y-2">
              <Label htmlFor="closing-cash">Uang Tunai di Laci</Label>
              <CurrencyInput
                id="closing-cash"
                className="h-11 text-base"
                placeholder="0"
                value={cash}
                onValueChange={setCash}
                aria-invalid={!!error}
                autoFocus
              />
              {diff !== null ? (
                <p className={cn("text-sm", diffClass(diff))}>Selisih: {formatDiff(diff)}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="closing-notes">Catatan</Label>
              <Textarea
                id="closing-notes"
                rows={2}
                maxLength={500}
                placeholder="Wajib diisi jika ada selisih kas"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isPending}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending || !summary}>
                {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                Tutup Shift
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

export function formatDiff(value: number) {
  if (value === 0) return "Pas (Rp0)"
  return value > 0 ? `Lebih ${formatCurrency(value)}` : `Kurang ${formatCurrency(-value)}`
}

export function diffClass(value: number) {
  if (value === 0) return "text-green-700 dark:text-green-400"
  return value > 0 ? "text-amber-700 dark:text-amber-400" : "text-destructive"
}

function Row({
  label,
  value,
  strong,
  muted,
  className,
}: {
  label: string
  value: string
  strong?: boolean
  muted?: boolean
  className?: string
}) {
  return (
    <div className={cn("flex justify-between gap-4", muted && "text-muted-foreground", className)}>
      <dt>{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold")}>{value}</dd>
    </div>
  )
}
