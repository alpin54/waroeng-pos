import type { OrderType } from "@/stores/pos-cart-store"

export type PosVariant = { id: string; name: string; price: number }

export type PosProduct = {
  id: string
  name: string
  sku: string
  price: number
  imageUrl: string | null
  categoryId: string | null
  variants: PosVariant[]
}

/**
 * Servings that can still be made, keyed by `${productId}:${variantId ?? ""}`
 * then order type. A missing key means the product has no recipe and its
 * stock is not tracked.
 */
export type PosAvailability = Record<string, Partial<Record<OrderType, number>>>

export type PosCategory = { id: string; name: string }

export type PaymentMethodOption = {
  code: string
  name: string
  type: "cash" | "qris" | "bank_transfer" | "debit" | "other"
}

export type PosOutlet = {
  id: string
  code: string
  name: string
  address: string | null
  phone: string | null
  receiptFooter: string | null
}

export type ReceiptData = {
  restaurantName: string
  outletName: string
  outletAddress: string | null
  outletPhone: string | null
  invoiceNumber: string
  soldAt: string
  cashierName: string
  orderType: OrderType
  tableNumber: string | null
  items: { name: string; quantity: number; unitPrice: number; discount: number; lineTotal: number; notes: string | null }[]
  subtotal: number
  discount: number
  tax: number
  serviceCharge: number
  grandTotal: number
  payments: { method: string; amount: number; reference: string | null }[]
  cashReceived: number | null
  change: number | null
  footer: string | null
  /** e.g. "CETAK ULANG #2"; printed at the top of reprinted copies */
  copyLabel?: string | null
  /** e.g. "DIREFUND" for refunded/void sales */
  statusLabel?: string | null
}

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  dine_in: "Makan di Tempat",
  takeaway: "Bungkus",
  delivery: "Delivery",
}

export const PAYMENT_TYPE_LABELS: Record<PaymentMethodOption["type"], string> = {
  cash: "Tunai",
  qris: "QRIS",
  bank_transfer: "Transfer Bank",
  debit: "Debit",
  other: "Lainnya",
}

export type HeldOrderLine = {
  productId: string
  variantId: string | null
  name: string
  quantity: number
  notes: string
}

export type HeldOrderSummary = {
  id: string
  label: string | null
  orderType: OrderType
  tableNumber: string | null
  itemCount: number
  heldBy: string
  heldByMe: boolean
  heldAt: string
  lines: HeldOrderLine[]
  orderNotes: string
  discount: number
}

export type ResumedOrder = Omit<HeldOrderSummary, "heldBy" | "heldByMe" | "heldAt" | "itemCount">
