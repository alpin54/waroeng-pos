"use client"

import { Clock, Loader2, Pause, Play, Trash2 } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { formatCurrency, formatDateTime } from "@/lib/utils/format"
import { cartTotals, usePosCart } from "@/stores/pos-cart-store"
import { cancelHeldOrder, holdOrder, resumeHeldOrder } from "./held-order-actions"
import { estimateHeldTotal, repriceHeldLines } from "./held-order-utils"
import { ORDER_TYPE_LABELS, type HeldOrderSummary, type PosProduct } from "./types"

/** Saves the current cart as a held order, then empties the cart. */
export function HoldOrderDialog({
  open,
  onOpenChange,
  outletId,
  onHeld,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  outletId: string
  onHeld: () => void
}) {
  const cart = usePosCart()
  // One id per dialog opening: a retried submit replays instead of duplicating.
  const [holdId, setHoldId] = useState(() => crypto.randomUUID())
  const [label, setLabel] = useState("")
  const [isPending, startTransition] = useTransition()
  const totals = cartTotals(cart.lines, cart.discount)

  function submit() {
    startTransition(async () => {
      const result = await holdOrder({
        id: holdId,
        outlet_id: outletId,
        order_type: cart.orderType,
        table_number: cart.orderType === "dine_in" ? cart.tableNumber : "",
        label,
        order_notes: cart.orderNotes,
        discount: totals.discount,
        lines: cart.lines.map((l) => ({
          product_id: l.productId,
          variant_id: l.variantId,
          quantity: l.quantity,
          notes: l.notes,
        })),
      })
      if (!result.ok) {
        toast.error("Gagal menahan pesanan", { description: result.error })
        return
      }
      cart.clear()
      toast.success(label.trim() ? `Pesanan "${label.trim()}" ditahan` : "Pesanan ditahan")
      setLabel("")
      setHoldId(crypto.randomUUID())
      onOpenChange(false)
      onHeld()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tahan Pesanan</DialogTitle>
          <DialogDescription>
            {cart.lines.reduce((n, l) => n + l.quantity, 0)} item · {formatCurrency(totals.grandTotal)}. Stok belum
            dipotong sampai pesanan dibayar.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Label htmlFor="hold-label">Nama pelanggan / keterangan (opsional)</Label>
          <Input
            id="hold-label"
            autoFocus
            maxLength={60}
            placeholder={cart.tableNumber ? `Meja ${cart.tableNumber}` : "Contoh: Pak Budi"}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={isPending || cart.lines.length === 0}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Pause className="size-4" />}
              Tahan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Lists the outlet's held orders with resume / cancel actions. */
export function HeldOrdersSheet({
  open,
  onOpenChange,
  orders,
  products,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  orders: HeldOrderSummary[]
  products: PosProduct[]
  onChanged: () => void
}) {
  const cart = usePosCart()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<HeldOrderSummary | null>(null)
  const [reason, setReason] = useState("")
  const [isPending, startTransition] = useTransition()
  const cartBusy = cart.lines.length > 0

  function resume(order: HeldOrderSummary) {
    setBusyId(order.id)
    startTransition(async () => {
      const result = await resumeHeldOrder(order.id)
      setBusyId(null)
      if (!result.ok) {
        toast.error("Gagal melanjutkan pesanan", { description: result.error })
        onChanged()
        return
      }
      const { cartLines, missing } = repriceHeldLines(result.data.lines, products)
      cart.load({
        lines: cartLines,
        orderType: result.data.orderType,
        tableNumber: result.data.tableNumber ?? "",
        orderNotes: result.data.orderNotes,
        discount: result.data.discount,
      })
      if (missing.length) {
        toast.warning("Sebagian item tidak tersedia lagi", {
          description: `${missing.join(", ")} tidak dijual di outlet ini dan tidak dimasukkan ke keranjang.`,
        })
      } else {
        toast.success("Pesanan dilanjutkan", { description: "Harga mengikuti daftar harga saat ini." })
      }
      onOpenChange(false)
      onChanged()
    })
  }

  function confirmCancel() {
    if (!cancelling) return
    const target = cancelling
    startTransition(async () => {
      const result = await cancelHeldOrder(target.id, reason)
      if (!result.ok) {
        toast.error("Gagal membatalkan pesanan", { description: result.error })
        return
      }
      toast.success("Pesanan ditahan dibatalkan")
      setCancelling(null)
      setReason("")
      onChanged()
    })
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b">
            <SheetTitle>Pesanan Ditahan</SheetTitle>
            <SheetDescription>
              {cartBusy
                ? "Tahan atau kosongkan pesanan saat ini sebelum melanjutkan pesanan lain."
                : "Pilih pesanan untuk dilanjutkan ke keranjang."}
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-3">
            {orders.length === 0 ? (
              <div className="flex h-40 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                <Pause className="size-8" aria-hidden />
                Tidak ada pesanan ditahan
              </div>
            ) : (
              <ul className="space-y-2">
                {orders.map((order) => (
                  <li key={order.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {order.label ?? (order.tableNumber ? `Meja ${order.tableNumber}` : "Tanpa nama")}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="size-3" aria-hidden />
                          {formatDateTime(order.heldAt)} · {order.heldByMe ? "Anda" : order.heldBy}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold whitespace-nowrap">
                          {formatCurrency(estimateHeldTotal(order.lines, products, order.discount))}
                        </p>
                        <Badge variant="secondary" className="mt-1">
                          {ORDER_TYPE_LABELS[order.orderType]}
                          {order.label && order.tableNumber ? ` · Meja ${order.tableNumber}` : ""}
                        </Badge>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                      {order.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={cartBusy || isPending}
                        onClick={() => resume(order)}
                      >
                        {busyId === order.id ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Play className="size-4" aria-hidden />
                        )}
                        Lanjutkan
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        aria-label={`Batalkan pesanan ${order.label ?? ""}`}
                        onClick={() => setCancelling(order)}
                      >
                        <Trash2 className="size-4 text-destructive" aria-hidden />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={!!cancelling} onOpenChange={(o) => !o && !isPending && setCancelling(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Batalkan pesanan ditahan?</DialogTitle>
            <DialogDescription>
              Pesanan {cancelling?.label ? `"${cancelling.label}" ` : ""}dihapus dari daftar dan tidak dapat
              dilanjutkan lagi. Tidak ada stok atau uang yang berubah.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="held-cancel-reason">Alasan (opsional)</Label>
            <Input
              id="held-cancel-reason"
              maxLength={200}
              placeholder="Contoh: pelanggan batal pesan"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={isPending} onClick={() => setCancelling(null)}>
              Kembali
            </Button>
            <Button variant="destructive" disabled={isPending} onClick={confirmCancel}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              Batalkan Pesanan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
