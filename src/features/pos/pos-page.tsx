"use client"

import { Minus, Pause, Plus, Search, ShoppingCart, StickyNote, Trash2, UtensilsCrossed } from "lucide-react"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import { formatCurrency } from "@/lib/utils/format"
import { cartTotals, lineKey, usePosCart, type OrderType, type PosCharges } from "@/stores/pos-cart-store"
import { HeldOrdersSheet, HoldOrderDialog } from "./held-orders"
import { PaymentDialog } from "./payment-dialog"
import {
  ORDER_TYPE_LABELS,
  type HeldOrderSummary,
  type PaymentMethodOption,
  type PosAvailability,
  type PosCategory,
  type PosOutlet,
  type PosProduct,
} from "./types"

type Props = {
  outlet: PosOutlet
  outlets: PosOutlet[]
  products: PosProduct[]
  categories: PosCategory[]
  availability: PosAvailability
  paymentMethods: PaymentMethodOption[]
  shiftId: string | null
  heldOrders: HeldOrderSummary[]
  charges: PosCharges
}

export function PosScreen({
  outlet,
  outlets,
  products,
  categories,
  availability,
  paymentMethods,
  shiftId,
  heldOrders,
  charges,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const cart = usePosCart()
  const [hydrated, setHydrated] = useState(false)
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState("all")
  const [variantProduct, setVariantProduct] = useState<PosProduct | null>(null)
  const [cartOpen, setCartOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [holding, setHolding] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)

  // Restore a persisted cart only on the client, then scope it to this outlet.
  useEffect(() => {
    void Promise.resolve(usePosCart.persist.rehydrate()).then(() => {
      usePosCart.getState().bindOutlet(outlet.id)
      setHydrated(true)
    })
  }, [outlet.id])

  const remaining = (productId: string, variantId: string | null) => {
    const key = lineKey(productId, variantId)
    const stock = availability[key]?.[cart.orderType]
    if (stock === undefined) return null
    const inCart = cart.lines.find((l) => l.key === key)?.quantity ?? 0
    return stock - inCart
  }

  const productRemaining = (product: PosProduct) => {
    if (product.variants.length === 0) return remaining(product.id, null)
    const values = product.variants.map((v) => remaining(product.id, v.id))
    if (values.some((v) => v === null)) return null
    return values.reduce<number>((sum, v) => sum + Math.max(0, v ?? 0), 0)
  }

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter(
      (p) =>
        (category === "all" || p.categoryId === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    )
  }, [products, category, query])

  const totals = cartTotals(cart.lines, cart.discount, charges)
  const itemCount = cart.lines.reduce((n, l) => n + l.quantity, 0)

  function addProduct(product: PosProduct) {
    if (product.variants.length > 0) {
      setVariantProduct(product)
      return
    }
    cart.add({ productId: product.id, variantId: null, name: product.name, unitPrice: product.price })
  }

  const cartPanel = (
    <CartPanel
      hydrated={hydrated}
      charges={charges}
      remaining={remaining}
      onPay={() => {
        setCartOpen(false)
        setPaying(true)
      }}
      onHold={() => {
        setCartOpen(false)
        setHolding(true)
      }}
    />
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
      {/* Products */}
      <section className="min-w-0 space-y-3 pb-24 lg:pb-0" aria-label="Daftar produk">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              placeholder="Cari produk atau SKU..."
              className="h-11 pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Cari produk"
            />
          </div>
          <Button variant="outline" className="h-11" onClick={() => setHeldOpen(true)}>
            <Pause className="size-4" aria-hidden />
            Ditahan
            {heldOrders.length > 0 ? (
              <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                {heldOrders.length}
              </span>
            ) : null}
          </Button>
          {outlets.length > 1 ? (
            <Select value={outlet.id} onValueChange={(id) => router.push(`${pathname}?outlet=${id}`)}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Outlet">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {outlets.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Kategori">
          {[{ id: "all", name: "Semua" }, ...categories].map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              onClick={() => setCategory(c.id)}
              className={cn(
                "h-9 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors",
                category === c.id ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
              )}
            >
              {c.name}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <div className="flex h-60 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-center text-sm text-muted-foreground">
            <UtensilsCrossed className="size-8" aria-hidden />
            {products.length === 0 ? "Belum ada produk aktif untuk outlet ini." : "Produk tidak ditemukan."}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((product) => {
              const left = productRemaining(product)
              const soldOut = left !== null && left <= 0
              const fromPrice = product.variants.length
                ? Math.min(...product.variants.map((v) => v.price))
                : product.price
              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={soldOut}
                  onClick={() => addProduct(product)}
                  className={cn(
                    "group flex flex-col overflow-hidden rounded-xl border bg-card text-left transition",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    soldOut ? "cursor-not-allowed opacity-50" : "hover:border-primary/60 hover:shadow-sm active:scale-[0.98]"
                  )}
                >
                  <div className="relative aspect-[4/3] w-full bg-muted">
                    {product.imageUrl ? (
                      <Image
                        src={product.imageUrl}
                        alt=""
                        fill
                        sizes="(min-width: 1280px) 15vw, (min-width: 640px) 25vw, 45vw"
                        className="object-cover"
                        unoptimized
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-3xl font-semibold text-muted-foreground/40">
                        {product.name.slice(0, 1)}
                      </div>
                    )}
                    {left !== null ? (
                      <span
                        className={cn(
                          "absolute top-2 right-2 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                          soldOut
                            ? "bg-destructive text-white"
                            : left <= 5
                              ? "bg-amber-500 text-white"
                              : "bg-background/90 text-foreground"
                        )}
                      >
                        {soldOut ? "Habis" : `Stok ${left}`}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-3">
                    <span className="line-clamp-2 text-sm leading-tight font-medium">{product.name}</span>
                    <span className="mt-auto text-sm font-semibold text-primary">
                      {product.variants.length ? "mulai " : ""}
                      {formatCurrency(fromPrice)}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Desktop cart */}
      <aside className="hidden lg:block" aria-label="Pesanan">
        <div className="sticky top-0 flex h-[calc(100dvh-7.5rem)] flex-col rounded-xl border bg-card">{cartPanel}</div>
      </aside>

      {/* Mobile cart bar + sheet */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 p-3 backdrop-blur lg:hidden">
        <Button size="lg" className="h-12 w-full justify-between" onClick={() => setCartOpen(true)}>
          <span className="flex items-center gap-2">
            <ShoppingCart className="size-4" />
            {hydrated ? `${itemCount} item` : "Pesanan"}
          </span>
          <span>{hydrated ? formatCurrency(totals.grandTotal) : ""}</span>
        </Button>
      </div>
      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent side="bottom" className="flex h-[90dvh] flex-col gap-0 p-0 lg:hidden">
          <SheetHeader className="sr-only">
            <SheetTitle>Pesanan</SheetTitle>
          </SheetHeader>
          {cartPanel}
        </SheetContent>
      </Sheet>

      <VariantPicker
        product={variantProduct}
        remaining={remaining}
        onClose={() => setVariantProduct(null)}
        onPick={(product, variant) => {
          cart.add({
            productId: product.id,
            variantId: variant.id,
            name: `${product.name} - ${variant.name}`,
            unitPrice: variant.price,
          })
          setVariantProduct(null)
        }}
      />

      <HoldOrderDialog
        open={holding}
        onOpenChange={setHolding}
        outletId={outlet.id}
        onHeld={() => router.refresh()}
      />
      <HeldOrdersSheet
        open={heldOpen}
        onOpenChange={setHeldOpen}
        orders={heldOrders}
        products={products}
        onChanged={() => router.refresh()}
      />

      <PaymentDialog
        open={paying}
        onOpenChange={(open) => {
          setPaying(open)
          if (!open) router.refresh()
        }}
        outletId={outlet.id}
        shiftId={shiftId}
        paymentMethods={paymentMethods}
        charges={charges}
      />
    </div>
  )
}

function CartPanel({
  hydrated,
  charges,
  remaining,
  onPay,
  onHold,
}: {
  hydrated: boolean
  charges: PosCharges
  remaining: (productId: string, variantId: string | null) => number | null
  onPay: () => void
  onHold: () => void
}) {
  const cart = usePosCart()
  const [notesFor, setNotesFor] = useState<string | null>(null)
  const totals = cartTotals(cart.lines, cart.discount, charges)
  const overStock = cart.lines.some((l) => {
    const left = remaining(l.productId, l.variantId)
    return left !== null && left < 0
  })

  return (
    <>
      <div className="space-y-3 border-b p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold">
            <ShoppingCart className="size-4" aria-hidden />
            Pesanan
          </h2>
          {cart.lines.length > 0 ? (
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={onHold}>
                <Pause className="size-4" aria-hidden />
                Tahan
              </Button>
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => cart.clear()}>
                Kosongkan
              </Button>
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Tipe pesanan">
          {(Object.keys(ORDER_TYPE_LABELS) as OrderType[]).map((type) => (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={cart.orderType === type}
              onClick={() => cart.setOrderType(type)}
              className={cn(
                "h-9 rounded-md text-xs font-medium transition-colors sm:text-sm",
                cart.orderType === type ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {ORDER_TYPE_LABELS[type]}
            </button>
          ))}
        </div>
        {cart.orderType === "dine_in" ? (
          <Input
            placeholder="No. meja (opsional)"
            value={cart.tableNumber}
            maxLength={20}
            onChange={(e) => cart.setTableNumber(e.target.value)}
            aria-label="Nomor meja"
          />
        ) : null}
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {!hydrated ? null : cart.lines.length === 0 ? (
          <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ShoppingCart className="size-8" aria-hidden />
            Ketuk produk untuk menambahkan
          </div>
        ) : (
          <ul className="space-y-1">
            {cart.lines.map((line) => {
              const left = remaining(line.productId, line.variantId)
              return (
                <li key={line.key} className="rounded-lg p-2 hover:bg-muted/50">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm leading-tight font-medium">{line.name}</p>
                      <p className="text-xs text-muted-foreground">{formatCurrency(line.unitPrice)}</p>
                      {left !== null && left < 0 ? (
                        <p className="text-xs text-destructive">Melebihi stok tersedia</p>
                      ) : null}
                    </div>
                    <p className="text-sm font-semibold whitespace-nowrap">
                      {formatCurrency(line.unitPrice * line.quantity)}
                    </p>
                  </div>
                  <div className="mt-2 flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-9"
                      aria-label={`Kurangi ${line.name}`}
                      onClick={() => cart.setQuantity(line.key, line.quantity - 1)}
                    >
                      {line.quantity === 1 ? <Trash2 className="size-4 text-destructive" /> : <Minus className="size-4" />}
                    </Button>
                    <Input
                      className="h-9 w-14 text-center"
                      inputMode="numeric"
                      aria-label={`Jumlah ${line.name}`}
                      value={line.quantity}
                      onChange={(e) => {
                        const value = Number(e.target.value.replace(/\D/g, ""))
                        if (value > 0) cart.setQuantity(line.key, Math.min(value, 999))
                      }}
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-9"
                      aria-label={`Tambah ${line.name}`}
                      disabled={line.quantity >= 999}
                      onClick={() => cart.setQuantity(line.key, line.quantity + 1)}
                    >
                      <Plus className="size-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn("ml-auto", line.notes && "text-primary")}
                      onClick={() => setNotesFor(notesFor === line.key ? null : line.key)}
                    >
                      <StickyNote className="size-4" />
                      Catatan
                    </Button>
                  </div>
                  {notesFor === line.key || line.notes ? (
                    <Input
                      className="mt-2 h-8 text-xs"
                      placeholder="Contoh: sambal dipisah, tidak pedas"
                      maxLength={200}
                      value={line.notes}
                      onChange={(e) => cart.setLineNotes(line.key, e.target.value)}
                      aria-label={`Catatan ${line.name}`}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t p-4">
        <Input
          placeholder="Catatan pesanan (opsional)"
          value={cart.orderNotes}
          maxLength={300}
          onChange={(e) => cart.setOrderNotes(e.target.value)}
          aria-label="Catatan pesanan"
        />
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span>{formatCurrency(totals.subtotal)}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-sm">
          <label htmlFor="pos-discount" className="text-muted-foreground">
            Diskon
          </label>
          <Input
            id="pos-discount"
            inputMode="numeric"
            className="h-8 w-32 text-right"
            placeholder="0"
            value={cart.discount ? new Intl.NumberFormat("id-ID").format(cart.discount) : ""}
            onChange={(e) => cart.setDiscount(Number(e.target.value.replace(/\D/g, "").slice(0, 10)))}
          />
        </div>
        {cart.discount > totals.subtotal && totals.subtotal > 0 ? (
          <p className="text-xs text-destructive">Diskon dibatasi sebesar subtotal.</p>
        ) : totals.discountTooHigh ? (
          <p className="text-xs text-destructive">
            Diskon kasir maksimal {formatCurrency(totals.maxDiscount)} ({charges.maxDiscountPercent}%). Minta owner atau admin.
          </p>
        ) : null}
        {totals.serviceCharge > 0 ? (
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Service ({charges.servicePercent}%)</span>
            <span>{formatCurrency(totals.serviceCharge)}</span>
          </div>
        ) : null}
        {totals.tax > 0 ? (
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Pajak ({charges.taxPercent}%)</span>
            <span>{formatCurrency(totals.tax)}</span>
          </div>
        ) : null}
        <div className="flex justify-between border-t pt-2 text-lg font-bold">
          <span>Total</span>
          <span>{formatCurrency(totals.grandTotal)}</span>
        </div>
        <Button
          size="lg"
          className="h-12 w-full text-base"
          disabled={!hydrated || cart.lines.length === 0 || totals.grandTotal <= 0 || overStock || totals.discountTooHigh}
          onClick={onPay}
        >
          {overStock ? "Stok tidak mencukupi" : "Bayar"}
        </Button>
      </div>
    </>
  )
}

function VariantPicker({
  product,
  remaining,
  onClose,
  onPick,
}: {
  product: PosProduct | null
  remaining: (productId: string, variantId: string | null) => number | null
  onClose: () => void
  onPick: (product: PosProduct, variant: PosProduct["variants"][number]) => void
}) {
  return (
    <Dialog open={!!product} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{product?.name}</DialogTitle>
          <DialogDescription>Pilih varian</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {product?.variants.map((variant) => {
            const left = remaining(product.id, variant.id)
            const soldOut = left !== null && left <= 0
            return (
              <button
                key={variant.id}
                type="button"
                disabled={soldOut}
                onClick={() => onPick(product, variant)}
                className={cn(
                  "flex min-h-20 flex-col items-start justify-between rounded-lg border p-3 text-left transition-colors",
                  soldOut ? "cursor-not-allowed opacity-50" : "hover:border-primary hover:bg-primary/5"
                )}
              >
                <span className="font-medium">{variant.name}</span>
                <span className="text-sm text-primary">{formatCurrency(variant.price)}</span>
                {left !== null ? (
                  <span className={cn("text-xs", soldOut ? "text-destructive" : "text-muted-foreground")}>
                    {soldOut ? "Habis" : `Stok ${left}`}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
