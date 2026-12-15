"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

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
import { cancelStockTransfer } from "./actions"
import type { TransferRow } from "./types"

export function CancelTransferDialog({
  transfer,
  open,
  onOpenChange,
}: {
  transfer: TransferRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function confirm() {
    if (reason.trim().length < 3) {
      setError("Alasan pembatalan wajib diisi")
      return
    }
    startTransition(async () => {
      const result = await cancelStockTransfer({ transfer_id: transfer.id, reason })
      if (!result.ok) {
        toast.error("Pembatalan gagal", { description: result.error })
        return
      }
      toast.success(`Transfer ${transfer.transfer_number} dibatalkan`, {
        description: transfer.status === "in_transit" ? "Stok dikembalikan ke lokasi sumber." : undefined,
      })
      onOpenChange(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Batalkan Transfer {transfer.transfer_number}?</DialogTitle>
          <DialogDescription>
            {transfer.status === "in_transit"
              ? `Barang sudah dikirim. Stok akan dikembalikan ke ${transfer.source_name} dengan nilai yang sama.`
              : "Draft ini belum memindahkan stok apa pun."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="cancel-reason">Alasan pembatalan</Label>
          <Textarea
            id="cancel-reason"
            rows={3}
            value={reason}
            aria-invalid={!!error}
            onChange={(e) => {
              setReason(e.target.value)
              setError(null)
            }}
          />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            Kembali
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={isPending}>
            {isPending ? "Memproses..." : "Batalkan Transfer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
