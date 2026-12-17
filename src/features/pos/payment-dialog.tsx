"use client"

import { Banknote, CheckCircle2, CreditCard, Landmark, Printer, QrCode, Wallet } from "lucide-react"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/utils/format"
import { cartTotals, usePosCart, type PosCharges } from "@/stores/pos-cart-store"
import { checkoutSale } from "./actions"
import { Receipt, usePrintReceipt, type PaperWidth } from "./receipt"
import type { PaymentMethodOption, ReceiptData } from "./types"

const METHOD_ICONS: Record<PaymentMethodOption["type"], typeof Wallet> = {
  cash: Banknote,
  qris: QrCode,
  bank_transfer: Landmark,
  debit: CreditCard,
  other: Wallet,
}

const PAPER_KEY = "ayam-penyet-receipt-width"

/** "Uang pas" plus the next round banknote amounts above the total. */
function quickCashAmounts(total: number) {
  const amounts = new Set<number>([total])
  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = Math.ceil(total / step) * step
    if (rounded > total) amounts.add(rounded)
  }
  return [...amounts].sort((a, b) => a - b).slice(0, 5)
}

export function PaymentDialog({
  open,
  onOpenChange,
  outletId,
  shiftId,
  paymentMethods,
  charges,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  outletId: string
  shiftId: string | null
  paymentMethods: PaymentMethodOption[]
  charges: PosCharges
}) {
  const cart = usePosCart()
  const { subtotal, discount, serviceCharge, tax, grandTotal, discountTooHigh } = cartTotals(cart.lines, cart.discount, charges)

  const [methodCode, setMethodCode] = useState(paymentMethods[0]?.code ?? "cash")
  const [cashInput, setCashInput] = useState("")
  const [reference, setReference] = useState("")
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [paper, setPaper] = useState<PaperWidth>(() =>
    typeof window !== "undefined" && window.localStorage.getItem(PAPER_KEY) === "58" ? "58" : "80"
  )
  const [isPending, startTransition] = useTransition()
  const printer = usePrintReceipt()

  const method = paymentMethods.find((m) => m.code === methodCode) ?? paymentMethods[0]
  const isCash = method?.type === "cash"
  const cashReceived = cashInput === "" ? 0 : Number(cashInput)
  const change = isCash ? cashReceived - grandTotal : 0
  const canPay =
    !!method && cart.lines.length > 0 && grandTotal > 0 && !discountTooHigh && (!isCash || cashReceived >= grandTotal)

  function reset() {
    setCashInput("")
    setReference("")
    setReceipt(null)
  }

  function pay() {
    if (!canPay || !method) return
    startTransition(async () => {
      const result = await checkoutSale({
        outlet_id: outletId,
        shift_id: shiftId,
        idempotency_key: cart.checkoutKey,
        order_type: cart.orderType,
        table_number: cart.tableNumber,
        order_notes: cart.orderNotes,
        discount,
        payment_type: method.type,
        payment_reference: isCash ? "" : reference,
        amount: grandTotal,
        cash_received: isCash ? cashReceived : null,
        items: cart.lines.map((line) => ({
          product_id: line.productId,
          variant_id: line.variantId,
          quantity: line.quantity,
          notes: line.notes,
        })),
      })

      if (!result.ok) {
        toast.error("Pembayaran gagal", { description: result.error })
        return
      }
      cart.clear()
      setReceipt(result.data)
    })
  }

  function finish() {
    reset()
    onOpenChange(false)
  }

  function choosePaper(width: PaperWidth) {
    setPaper(width)
    window.localStorage.setItem(PAPER_KEY, width)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (isPending) return
        if (!next) finish()
        else onOpenChange(next)
      }}
    >
      <DialogContent
        className="flex h-dvh max-h-dvh w-full max-w-full flex-col gap-0 overflow-y-auto rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-xl"
        onInteractOutside={(e) => e.preventDefault()}
      >
        {receipt ? (
          <>
            <DialogHeader className="items-center border-b p-6 text-center">
              <CheckCircle2 className="size-10 text-green-600" aria-hidden />
              <DialogTitle>Pembayaran Berhasil</DialogTitle>
              <DialogDescription>{receipt.invoiceNumber}</DialogDescription>
              {receipt.change !== null ? (
                <p className="pt-2 text-sm">
                  Kembalian <span className="block text-3xl font-bold">{formatCurrency(receipt.change)}</span>
                </p>
              ) : null}
            </DialogHeader>
            <div className="flex flex-1 justify-center overflow-y-auto bg-muted/40 p-4">
              <div className="h-fit rounded border bg-white p-3 shadow-sm">
                <Receipt data={receipt} width={paper} />
              </div>
            </div>
            <DialogFooter className="flex-col gap-3 border-t p-4 sm:flex-col">
              <div className="flex items-center justify-center gap-2 text-sm">
                <span className="text-muted-foreground">Kertas</span>
                {(["58", "80"] as const).map((w) => (
                  <Button key={w} size="sm" variant={paper === w ? "default" : "outline"} onClick={() => choosePaper(w)}>
                    {w}mm
                  </Button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" onClick={() => printer.print(receipt, paper)}>
                  <Printer className="size-4" />
                  Cetak Struk
                </Button>
                <Button size="lg" onClick={finish} autoFocus>
                  Transaksi Baru
                </Button>
              </div>
            </DialogFooter>
            {printer.portal}
          </>
        ) : (
          <>
            <DialogHeader className="border-b p-4 text-left sm:p-6">
              <DialogTitle>Pembayaran</DialogTitle>
              <DialogDescription>
                {cart.lines.reduce((n, l) => n + l.quantity, 0)} item · Subtotal {formatCurrency(subtotal)}
                {discount > 0 ? ` · Diskon ${formatCurrency(discount)}` : ""}
                {serviceCharge > 0 ? ` · Service ${formatCurrency(serviceCharge)}` : ""}
                {tax > 0 ? ` · Pajak ${formatCurrency(tax)}` : ""}
              </DialogDescription>
            </DialogHeader>

            <div className="flex-1 space-y-5 p-4 sm:p-6">
              <div className="rounded-lg bg-primary/10 p-4 text-center">
                <p className="text-sm text-muted-foreground">Total Tagihan</p>
                <p className="text-3xl font-bold text-primary">{formatCurrency(grandTotal)}</p>
              </div>

              <div className="space-y-2">
                <Label>Metode Pembayaran</Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Metode pembayaran">
                  {paymentMethods.map((m) => {
                    const Icon = METHOD_ICONS[m.type]
                    const active = m.code === method?.code
                    return (
                      <button
                        key={m.code}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setMethodCode(m.code)}
                        className={cn(
                          "flex h-14 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                          active ? "border-primary bg-primary/10 text-primary" : "hover:bg-muted"
                        )}
                      >
                        <Icon className="size-4" aria-hidden />
                        {m.name}
                      </button>
                    )
                  })}
                </div>
              </div>

              {isCash ? (
                <div className="space-y-2">
                  <Label htmlFor="cash-received">Uang Diterima</Label>
                  <Input
                    id="cash-received"
                    inputMode="numeric"
                    placeholder="0"
                    className="h-12 text-right text-lg"
                    value={cashInput === "" ? "" : new Intl.NumberFormat("id-ID").format(Number(cashInput))}
                    onChange={(e) => setCashInput(e.target.value.replace(/\D/g, "").slice(0, 12))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") pay()
                    }}
                    autoFocus
                  />
                  <div className="flex flex-wrap gap-2">
                    {quickCashAmounts(grandTotal).map((amount) => (
                      <Button
                        key={amount}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCashInput(String(amount))}
                      >
                        {amount === grandTotal ? "Uang Pas" : formatCurrency(amount)}
                      </Button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <span className="text-sm text-muted-foreground">Kembalian</span>
                    <span className={cn("text-xl font-semibold", change < 0 && "text-destructive")}>
                      {cashInput === "" ? "-" : change < 0 ? `Kurang ${formatCurrency(-change)}` : formatCurrency(change)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="payment-reference">No. Referensi (opsional)</Label>
                  <Input
                    id="payment-reference"
                    placeholder="Contoh: 4 digit terakhir / ID transaksi"
                    value={reference}
                    maxLength={100}
                    onChange={(e) => setReference(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Pastikan pembayaran {method?.name} sudah diterima sebelum menyelesaikan transaksi.
                  </p>
                </div>
              )}
            </div>

            <DialogFooter className="grid grid-cols-2 gap-2 border-t p-4 sm:p-6">
              <Button variant="outline" size="lg" onClick={finish} disabled={isPending}>
                Kembali
              </Button>
              <Button size="lg" onClick={pay} disabled={!canPay || isPending}>
                {isPending ? "Memproses..." : `Bayar ${formatCurrency(grandTotal)}`}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
