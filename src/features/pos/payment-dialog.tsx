"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toast } from "sonner"
import { formatCurrency } from "@/lib/utils/format"

interface CartItem {
  product_id: string
  product_name: string
  base_selling_price: number
  quantity: number
}

interface PaymentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  cartItems: CartItem[]
  subtotal: number
  discount: number
  grandTotal: number
  orderType: string
  outletId: string
  userId: string
  locations: Array<{ id: string; name: string }>
  onSuccess?: () => void
}

const PAYMENT_METHODS = [
  { value: "cash", label: "Tunai" },
  { value: "qris", label: "QRIS" },
  { value: "bank_transfer", label: "Transfer Bank" },
  { value: "debit", label: "Debit" },
]

export function PaymentDialog({
  open,
  onOpenChange,
  cartItems,
  subtotal,
  discount,
  grandTotal,
  orderType,
  outletId,
  userId,
  locations,
  onSuccess,
}: PaymentDialogProps) {
  const [paymentMethod, setPaymentMethod] = useState("cash")
  const [cashReceived, setCashReceived] = useState<number>(grandTotal)
  const [locationId, setLocationId] = useState<string>(locations[0]?.id || "")
  const [pending, setPending] = useState(false)
  const supabase = createClient()

  const change = paymentMethod === "cash" ? Math.max(0, cashReceived - grandTotal) : 0

  async function processPayment() {
    try {
      setPending(true)

      if (paymentMethod === "cash" && cashReceived < grandTotal) {
        toast.error("Uang tunai tidak cukup")
        return
      }

      const payload = {
        p_outlet_id: outletId,
        p_location_id: locationId,
        p_order_type: orderType,
        p_items: cartItems.map(item => ({
          product_id: item.product_id,
          quantity: item.quantity,
        })),
        p_subtotal: subtotal,
        p_discount: discount,
        p_grand_total: grandTotal,
        p_payment_method: paymentMethod,
        p_cash_received: paymentMethod === "cash" ? cashReceived : null,
      }

      const { data: result, error } = await supabase.rpc("checkout_sale", payload)

      if (error) {
        console.error("Checkout error:", error)
        toast.error(`Gagal: ${error.message}`)
        return
      }

      toast.success(
        `Transaksi ${result.invoice_number} berhasil. Total: ${formatCurrency(grandTotal)}`
      )

      // Print receipt (simulated)
      window.print()

      onSuccess?.()
      onOpenChange(false)
    } catch (err) {
      console.error("Error:", err)
      toast.error("Terjadi kesalahan saat memproses pembayaran")
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pembayaran</DialogTitle>
          <DialogDescription>Konfirmasi pembayaran dan metode pembayaran</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Payment Method */}
          <div>
            <Label className="text-sm font-medium">Metode Pembayaran</Label>
            <Select value={paymentMethod} onValueChange={setPaymentMethod}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYMENT_METHODS.map(pm => (
                  <SelectItem key={pm.value} value={pm.value}>
                    {pm.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Location */}
          <div>
            <Label className="text-sm font-medium">Lokasi</Label>
            <Select value={locationId} onValueChange={setLocationId}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {locations.map(loc => (
                  <SelectItem key={loc.id} value={loc.id}>
                    {loc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Summary */}
          <div className="bg-muted p-3 rounded-lg space-y-1 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatCurrency(discount)}</span>
            </div>
            <div className="border-t pt-1 flex justify-between font-bold">
              <span>Total</span>
              <span>{formatCurrency(grandTotal)}</span>
            </div>
          </div>

          {/* Cash Received (for cash payments) */}
          {paymentMethod === "cash" && (
            <div>
              <Label className="text-sm font-medium">Uang Diterima</Label>
              <Input
                type="number"
                value={cashReceived}
                onChange={e => setCashReceived(Number(e.target.value))}
                className="mt-1"
                min="0"
              />
              <div className="mt-2 text-sm">
                <div className="flex justify-between">
                  <span>Kembalian</span>
                  <span className="font-semibold">{formatCurrency(change)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1"
            >
              Batal
            </Button>
            <Button
              onClick={processPayment}
              disabled={pending || (paymentMethod === "cash" && cashReceived < grandTotal)}
              className="flex-1"
            >
              {pending ? "Memproses..." : "Bayar"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
