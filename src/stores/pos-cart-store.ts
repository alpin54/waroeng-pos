import { create } from "zustand"
import { persist } from "zustand/middleware"

export type OrderType = "dine_in" | "takeaway" | "delivery"

export type CartLine = {
  key: string
  productId: string
  variantId: string | null
  name: string
  unitPrice: number
  quantity: number
  notes: string
}

type CartState = {
  outletId: string | null
  /** Idempotency key for the current order; renewed only after a completed sale. */
  checkoutKey: string
  lines: CartLine[]
  orderType: OrderType
  tableNumber: string
  orderNotes: string
  discount: number
}

type CartActions = {
  /** Clears the cart when the POS is opened for a different outlet. */
  bindOutlet: (outletId: string) => void
  add: (line: Omit<CartLine, "key" | "quantity" | "notes">) => void
  setQuantity: (key: string, quantity: number) => void
  setLineNotes: (key: string, notes: string) => void
  remove: (key: string) => void
  setOrderType: (orderType: OrderType) => void
  setTableNumber: (value: string) => void
  setOrderNotes: (value: string) => void
  setDiscount: (value: number) => void
  /** Empties the cart and starts a new order (new idempotency key). */
  clear: () => void
  /** Replaces the cart with a resumed held order (new idempotency key). */
  load: (order: Pick<CartState, "lines" | "orderType" | "tableNumber" | "orderNotes" | "discount">) => void
}

const newKey = () => crypto.randomUUID()

const EMPTY: Omit<CartState, "outletId" | "checkoutKey"> = {
  lines: [],
  orderType: "dine_in",
  tableNumber: "",
  orderNotes: "",
  discount: 0,
}

export const lineKey = (productId: string, variantId: string | null) => `${productId}:${variantId ?? ""}`

export const usePosCart = create<CartState & CartActions>()(
  persist(
    (set) => ({
      outletId: null,
      checkoutKey: newKey(),
      ...EMPTY,
      bindOutlet: (outletId) =>
        set((state) => (state.outletId === outletId ? state : { outletId, checkoutKey: newKey(), ...EMPTY })),
      add: (line) =>
        set((state) => {
          const key = lineKey(line.productId, line.variantId)
          const existing = state.lines.find((l) => l.key === key)
          if (existing) {
            return { lines: state.lines.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l)) }
          }
          return { lines: [...state.lines, { ...line, key, quantity: 1, notes: "" }] }
        }),
      setQuantity: (key, quantity) =>
        set((state) => ({
          lines:
            quantity <= 0
              ? state.lines.filter((l) => l.key !== key)
              : state.lines.map((l) => (l.key === key ? { ...l, quantity: Math.floor(quantity) } : l)),
        })),
      setLineNotes: (key, notes) =>
        set((state) => ({ lines: state.lines.map((l) => (l.key === key ? { ...l, notes } : l)) })),
      remove: (key) => set((state) => ({ lines: state.lines.filter((l) => l.key !== key) })),
      setOrderType: (orderType) =>
        set((state) => ({ orderType, tableNumber: orderType === "dine_in" ? state.tableNumber : "" })),
      setTableNumber: (tableNumber) => set({ tableNumber }),
      setOrderNotes: (orderNotes) => set({ orderNotes }),
      setDiscount: (discount) => set({ discount: Number.isFinite(discount) && discount > 0 ? Math.round(discount) : 0 }),
      clear: () => set({ ...EMPTY, checkoutKey: newKey() }),
      load: (order) => set({ ...EMPTY, ...order, checkoutKey: newKey() }),
    }),
    // Rehydrated manually after mount (see PosScreen) to avoid SSR hydration mismatches.
    { name: "waroeng-pos-pos-cart", skipHydration: true }
  )
)

/** Owner settings for checkout; the database applies the same rules. */
export type PosCharges = {
  servicePercent: number
  taxPercent: number
  /** Cashier discount cap as % of the subtotal; null = no cap for this user. */
  maxDiscountPercent: number | null
}

export const NO_CHARGES: PosCharges = { servicePercent: 0, taxPercent: 0, maxDiscountPercent: null }

// Same formula as checkout_sale (0032), in integer hundredths of a percent so
// rounding matches the database exactly.
const pct = (amount: number, percent: number) => Math.round((amount * Math.round(percent * 100)) / 10000)

export function cartTotals(lines: CartLine[], discount: number, charges: PosCharges = NO_CHARGES) {
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0)
  const appliedDiscount = Math.min(discount, subtotal)
  const base = subtotal - appliedDiscount
  const serviceCharge = pct(base, charges.servicePercent)
  const tax = pct(base + serviceCharge, charges.taxPercent)
  const maxDiscount =
    charges.maxDiscountPercent === null ? null : Math.floor((subtotal * Math.round(charges.maxDiscountPercent * 100)) / 10000)
  return {
    subtotal,
    discount: appliedDiscount,
    serviceCharge,
    tax,
    grandTotal: base + serviceCharge + tax,
    maxDiscount,
    discountTooHigh: maxDiscount !== null && appliedDiscount > maxDiscount,
  }
}
