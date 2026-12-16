"use client"

import { Loader2, Wallet } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { formatCurrency, todayInJakarta } from "@/lib/utils/format"
import { recordPurchasePayment, type PurchasePaymentInput } from "./actions"

const METHODS: { value: PurchasePaymentInput["payment_method"]; label: string }[] = [
  { value: "bank_transfer", label: "Transfer Bank" },
  { value: "cash", label: "Tunai" },
  { value: "qris", label: "QRIS" },
  { value: "debit", label: "Debit" },
  { value: "other", label: "Lainnya" },
]

/** Records a payment against an outstanding purchase. */
export function PayPurchaseButton({
  purchaseId,
  invoiceNumber,
  purchaseDate,
  outstanding,
}: {
  purchaseId: string
  invoiceNumber: string
  purchaseDate: string
  outstanding: number
}) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState<PurchasePaymentInput["payment_method"]>("bank_transfer")
  const [reference, setReference] = useState("")
  const [paidOn, setPaidOn] = useState(todayInJakarta())
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const entered = Number(amount || 0)
  // The input holds whole rupiah; within 1 rupiah of the balance means "pay it off" (incl. cents).
  const value = entered > 0 && Math.abs(entered - outstanding) < 1 ? outstanding : entered

  function submit() {
    setError(null)
    if (value <= 0) return setError("Isi jumlah pembayaran")
    if (value > outstanding) return setError(`Melebihi sisa tagihan ${formatCurrency(outstanding)}`)
    startTransition(async () => {
      const result = await recordPurchasePayment({
        purchase_id: purchaseId,
        amount: value,
        payment_method: method,
        reference,
        paid_on: paidOn,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      toast.success(result.data.status === "paid" ? `${invoiceNumber} lunas` : `Pembayaran ${invoiceNumber} dicatat`, {
        description:
          result.data.outstanding > 0 ? `Sisa tagihan ${formatCurrency(result.data.outstanding)}` : undefined,
      })
      setOpen(false)
      setAmount("")
      setReference("")
    })
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <Wallet className="size-4" aria-hidden />
        Bayar
      </Button>
      <Dialog open={open} onOpenChange={(o) => !isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Bayar {invoiceNumber}</DialogTitle>
            <DialogDescription>Sisa tagihan {formatCurrency(outstanding)}.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor={`pay-amount-${purchaseId}`}>Jumlah</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7"
                  onClick={() => setAmount(String(Math.floor(outstanding)))}
                >
                  Lunasi
                </Button>
              </div>
              <CurrencyInput id={`pay-amount-${purchaseId}`} value={amount} onValueChange={setAmount} autoFocus />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Metode</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as PurchasePaymentInput["payment_method"])}>
                  <SelectTrigger className="w-full" aria-label="Metode pembayaran">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {METHODS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`pay-date-${purchaseId}`}>Tanggal</Label>
                <Input
                  id={`pay-date-${purchaseId}`}
                  type="date"
                  min={purchaseDate}
                  max={todayInJakarta()}
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`pay-ref-${purchaseId}`}>No. referensi (opsional)</Label>
              <Input
                id={`pay-ref-${purchaseId}`}
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Simpan Pembayaran
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
