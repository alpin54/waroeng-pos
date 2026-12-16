"use client"

import { Loader2, Minus, Plus } from "lucide-react"
import { useMemo, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/utils/format"
import { PAYMENT_TYPE_LABELS } from "@/features/pos/types"
import { requestRefund, type PaymentType, type SaleDetail } from "./actions"
import type { RefundKind } from "./constants"

type Line = { quantity: number; restock: boolean }

/**
 * Cashiers submit a request for owner/admin approval; owner/admin process it
 * immediately. Amounts shown are estimates; the database computes the final
 * figure (share of the amount actually paid).
 */
export function RefundRequestDialog({
  saleId,
  invoiceNumber,
  detail,
  canApprove,
  open,
  onOpenChange,
  onDone,
}: {
  saleId: string
  invoiceNumber: string
  detail: SaleDetail
  canApprove: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}) {
  const canVoid = detail.status === "completed" && detail.refunds.every((r) => r.status === "rejected")
  const [kind, setKind] = useState<RefundKind>("refund")
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [restockAll, setRestockAll] = useState(true)
  const [reason, setReason] = useState("")
  const [method, setMethod] = useState<PaymentType | null>(
    detail.paymentMethods.length === 1 ? detail.paymentMethods[0] : null
  )
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const [isPending, startTransition] = useTransition()

  const ratio = detail.subtotal > 0 ? detail.grandTotal / detail.subtotal : 0
  const estimate = useMemo(() => {
    if (kind === "void") return detail.grandTotal
    return detail.items.reduce((sum, item) => {
      const q = lines[item.id]?.quantity ?? 0
      return sum + Math.round(((item.lineTotal * q) / item.quantity) * ratio * 100) / 100
    }, 0)
  }, [kind, lines, detail, ratio])

  function setQty(itemId: string, max: number, next: number) {
    const quantity = Math.min(max, Math.max(0, next))
    setLines((prev) => ({ ...prev, [itemId]: { quantity, restock: prev[itemId]?.restock ?? true } }))
  }

  function submit() {
    if (isPending) return
    const items = Object.entries(lines)
      .filter(([, l]) => l.quantity > 0)
      .map(([saleItemId, l]) => ({ saleItemId, quantity: l.quantity, restock: l.restock }))
    if (kind === "refund" && items.length === 0) return setError("Pilih minimal satu item untuk direfund.")
    if (reason.trim().length < 3) return setError("Alasan wajib diisi.")
    if (!method) return setError("Pilih metode pengembalian dana.")
    setError(null)

    startTransition(async () => {
      const result = await requestRefund({
        saleId,
        kind,
        reason,
        refundMethod: method,
        restock: restockAll,
        items: kind === "void" ? [] : items,
        idempotencyKey: key,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(
        result.data.status === "approved"
          ? `${kind === "void" ? "Void" : "Refund"} ${result.data.refundNumber} diproses`
          : `Pengajuan ${result.data.refundNumber} dikirim, menunggu persetujuan owner/admin`
      )
      setKey(crypto.randomUUID())
      setLines({})
      setReason("")
      onOpenChange(false)
      onDone()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{canApprove ? "Refund / Void" : "Ajukan Refund / Void"}</DialogTitle>
          <DialogDescription>
            {invoiceNumber}.{" "}
            {canApprove
              ? "Diproses langsung dan tercatat di audit log."
              : "Pengajuan akan diproses setelah disetujui owner atau admin."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Jenis pengajuan">
          {(["refund", "void"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              disabled={k === "void" && !canVoid}
              onClick={() => setKind(k)}
              className={cn(
                "rounded-lg border p-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                kind === k ? "border-primary bg-primary/5" : "hover:bg-muted"
              )}
            >
              <p className="font-medium">{k === "refund" ? "Refund item" : "Void transaksi"}</p>
              <p className="text-xs text-muted-foreground">
                {k === "refund" ? "Kembalikan sebagian atau seluruh item" : "Batalkan seluruh transaksi"}
              </p>
            </button>
          ))}
        </div>

        {kind === "refund" ? (
          <div className="divide-y rounded-lg border">
            {detail.items.map((item) => {
              const line = lines[item.id]
              const qty = line?.quantity ?? 0
              return (
                <div key={item.id} className="space-y-2 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{item.name}</p>
                      <p className="text-xs text-muted-foreground">
                        Terjual {item.quantity} · bisa direfund {item.refundable}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="size-8"
                        disabled={qty <= 0}
                        onClick={() => setQty(item.id, item.refundable, qty - 1)}
                        aria-label={`Kurangi ${item.name}`}
                      >
                        <Minus className="size-4" />
                      </Button>
                      <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
                        {qty}
                      </span>
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        className="size-8"
                        disabled={qty >= item.refundable}
                        onClick={() => setQty(item.id, item.refundable, qty + 1)}
                        aria-label={`Tambah ${item.name}`}
                      >
                        <Plus className="size-4" />
                      </Button>
                    </div>
                  </div>
                  {qty > 0 ? (
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Checkbox
                        checked={line?.restock ?? true}
                        onCheckedChange={(v) =>
                          setLines((prev) => ({ ...prev, [item.id]: { quantity: qty, restock: v === true } }))
                        }
                      />
                      Kembalikan bahan ke stok (belum diolah/disajikan)
                    </label>
                  ) : null}
                </div>
              )
            })}
          </div>
        ) : (
          <label className="flex items-center gap-2 rounded-lg border p-3 text-sm">
            <Checkbox checked={restockAll} onCheckedChange={(v) => setRestockAll(v === true)} />
            Kembalikan semua bahan ke stok (pesanan belum diolah)
          </label>
        )}

        {detail.paymentMethods.length > 1 ? (
          <div className="space-y-2">
            <Label>Metode Pengembalian Dana</Label>
            <Select value={method ?? ""} onValueChange={(v) => setMethod(v as PaymentType)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pilih metode" />
              </SelectTrigger>
              <SelectContent>
                {detail.paymentMethods.map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_TYPE_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="space-y-2">
          <Label htmlFor="refund-reason">Alasan</Label>
          <Textarea
            id="refund-reason"
            rows={2}
            maxLength={500}
            placeholder="Contoh: pesanan salah, pelanggan batal"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg bg-muted/60 p-3 text-sm">
          <span>
            Estimasi dana kembali{method ? ` (${PAYMENT_TYPE_LABELS[method]})` : ""}
          </span>
          <span className="font-semibold tabular-nums">{formatCurrency(estimate)}</span>
        </div>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Batal
          </Button>
          <Button variant="destructive" onClick={submit} disabled={isPending}>
            {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {canApprove ? (kind === "void" ? "Void Transaksi" : "Proses Refund") : "Kirim Pengajuan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
