"use client"

import { Check, Loader2, X } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"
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
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency } from "@/lib/utils/format"
import { approveRefund, rejectRefund } from "./actions"

/** Approve / reject buttons for a pending refund (owner/admin). */
export function RefundDecision({
  refundId,
  refundNumber,
  amount,
  methodLabel,
  onDone,
}: {
  refundId: string
  refundNumber: string
  amount: number
  methodLabel: string
  onDone: () => void
}) {
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  return (
    <div className="flex gap-2">
      <ConfirmDialog
        trigger={
          <Button size="sm">
            <Check className="size-4" aria-hidden />
            Setujui
          </Button>
        }
        title={`Setujui ${refundNumber}?`}
        description={`Dana ${formatCurrency(amount)} dikembalikan via ${methodLabel}. Stok yang dipilih dikembalikan dan transaksi diperbarui. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Setujui"
        onConfirm={async () => {
          const r = await approveRefund(refundId)
          if (!r.ok) {
            toast.error("Gagal menyetujui", { description: r.error })
            return
          }
          toast.success(`${r.data.refundNumber} disetujui`)
          onDone()
        }}
      />
      <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>
        <X className="size-4" aria-hidden />
        Tolak
      </Button>

      <Dialog open={rejecting} onOpenChange={(o) => !isPending && setRejecting(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tolak {refundNumber}</DialogTitle>
            <DialogDescription>Alasan penolakan akan terlihat oleh kasir yang mengajukan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`reject-${refundId}`}>Alasan</Label>
            <Textarea
              id={`reject-${refundId}`}
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(false)} disabled={isPending}>
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={isPending}
              onClick={() =>
                startTransition(async () => {
                  const r = await rejectRefund(refundId, reason)
                  if (!r.ok) {
                    setError(r.error)
                    return
                  }
                  toast.success(`${refundNumber} ditolak`)
                  setRejecting(false)
                  setReason("")
                  setError(null)
                  onDone()
                })
              }
            >
              {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Tolak Pengajuan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
